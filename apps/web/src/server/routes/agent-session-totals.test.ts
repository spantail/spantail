import {
	createExecutionContext,
	waitOnExecutionContext,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import type {
	AgentSessionBatch,
	AgentSessionEventInput,
	AgentSessionModelUsage,
} from "#core";
import { createDb, ingestAgentSessionBatch, schema } from "#db";

import { type D1Usage, meteredD1 } from "../../../test/d1-meter";
import { issueIngestToken, signUpUser } from "../../../test/helpers";
import worker from "../index";

// A session's tokens and agent time grow by the rows that were new
// (docs/data-model.md, Idempotency). Whatever arrives, however often and in
// whatever order, they must equal the sum of the stored rows.

const db = () => createDb(env.DB);

let token: string;
let user: { userId: string; ingestTokenId: string };
beforeEach(async () => {
	const cookie = await signUpUser("ada", "ada@example.com");
	const issued = await issueIngestToken(cookie);
	token = issued.token;
	user = { userId: issued.user.id, ingestTokenId: issued.tokenId };
});

const T0 = Date.parse("2026-12-04T02:00:00Z");
const at = (second: number) => new Date(T0 + second * 1000);

const call = (
	requestId: string,
	second: number,
	fields: Partial<AgentSessionEventInput> = {},
): AgentSessionEventInput => ({
	requestId,
	timestamp: at(second),
	model: "model-a",
	inputTokens: 2,
	outputTokens: 70,
	cacheReadTokens: 100,
	cacheCreationTokens: 30,
	reasoningOutputTokens: null,
	effort: null,
	serviceTier: null,
	speed: null,
	subagentId: null,
	durationMs: null,
	timeToFirstChunkMs: null,
	attributes: { "app.version": "1.0.0" },
	...fields,
});

/** A provisional Codex call, keyed by its time as OTel ingest keys it. */
const otel = (second: number, fields: Partial<AgentSessionEventInput> = {}) =>
	call(`otel:${at(second).toISOString()}`, second, fields);

const sample = (second: number, durationMs: number) => ({
	startTimeUnixNano: `${at(second).getTime()}000000`,
	timeUnixNano: `${at(second + 60).getTime()}000000`,
	durationMs,
});

function batch(fields: Partial<AgentSessionBatch> = {}): AgentSessionBatch {
	return {
		product: "claude_code",
		productSessionId: "s1",
		startedAt: at(0),
		endedAt: null,
		repositoryUrl: null,
		providerAccount: null,
		events: [],
		agentTime: [],
		...fields,
	};
}

const ingest = (
	fields: Partial<AgentSessionBatch>,
	explicit?: { workspaceId: string },
) => ingestAgentSessionBatch(db(), { ...user, batch: batch(fields), explicit });

/** The only session, after checking its totals against its stored rows. */
async function checkedSession() {
	const [session, ...others] = await db().select().from(schema.agentSessions);
	if (!session) throw new Error("no session");
	expect(others).toEqual([]);
	const events = await db()
		.select()
		.from(schema.agentSessionEvents)
		.orderBy(schema.agentSessionEvents.requestId);
	const samples = await db().select().from(schema.agentSessionTimeSamples);

	const byModel = new Map<string, AgentSessionModelUsage>();
	for (const e of events) {
		const sum = byModel.get(e.model) ?? {
			model: e.model,
			inputTokens: 0,
			outputTokens: 0,
			cacheReadTokens: 0,
			cacheCreationTokens: 0,
		};
		sum.inputTokens += e.inputTokens;
		sum.outputTokens += e.outputTokens;
		sum.cacheReadTokens += e.cacheReadTokens;
		sum.cacheCreationTokens += e.cacheCreationTokens;
		byModel.set(e.model, sum);
	}
	expect(session.usage).toEqual(
		events.length === 0
			? null
			: [...byModel.values()].sort((a, b) => (a.model < b.model ? -1 : 1)),
	);
	expect(session.agentTimeMs).toBe(
		samples.length === 0
			? null
			: samples.reduce((sum, s) => sum + s.durationMs, 0),
	);
	expect(events.every((e) => e.workspaceId === session.workspaceId)).toBe(true);
	return { session, events, samples };
}

async function workspace(slug: string): Promise<string> {
	const id = crypto.randomUUID();
	await db().insert(schema.workspaces).values({ id, slug, name: slug });
	await db()
		.insert(schema.workspaceMembers)
		.values({ workspaceId: id, userId: user.userId, role: "member" });
	return id;
}

/** Sends a re-read through the whole Worker and returns what it cost D1. */
async function reread(
	product: AgentSessionBatch["product"],
	events: AgentSessionEventInput[],
): Promise<D1Usage> {
	const { db: metered, usage } = meteredD1();
	const ctx = createExecutionContext();
	const response = await worker.fetch(
		new Request("https://example.com/api/v2/ingest/agent-sessions", {
			method: "POST",
			headers: {
				"content-type": "application/json",
				authorization: `Bearer ${token}`,
			},
			body: JSON.stringify({
				product,
				productSessionId: "s1",
				// An unknown fact is left out of the request.
				events: events.map(({ attributes: _, ...e }) =>
					Object.fromEntries(Object.entries(e).filter(([, v]) => v !== null)),
				),
			}),
		}) as Parameters<typeof worker.fetch>[0],
		{ ...env, DB: metered },
		ctx,
	);
	await waitOnExecutionContext(ctx);
	expect(response.status).toBe(204);
	return usage;
}

// The D1 queries one request may run on Workers Free.
const FREE_QUERY_LIMIT = 50;

for (const product of ["claude_code", "codex"] as const) {
	it(`stores 5,000 calls within the Free query limit, and adds one without reading them (${product})`, async () => {
		const calls = Array.from({ length: 5000 }, (_, i) =>
			call(`req_${i}`, i, {
				model: i % 2 ? "model-a" : "model-b",
				reasoningOutputTokens: 5,
				effort: "high",
				serviceTier: "default",
			}),
		);
		const first = await reread(product, calls);
		expect(first.queries).toBeLessThanOrEqual(FREE_QUERY_LIMIT);
		const stored = await checkedSession();
		expect(stored.events).toHaveLength(5000);

		const again = await reread(product, calls);
		expect(again.queries).toBeLessThanOrEqual(FREE_QUERY_LIMIT);
		// Not one call is written again: it costs what a request without calls does.
		expect(again.rowsWritten).toBe((await reread(product, [])).rowsWritten);
		const repeated = await checkedSession();
		expect(repeated.events).toEqual(stored.events);
		expect(repeated.session.usage).toEqual(stored.session.usage);

		const one = await reread(product, [call("req_new", 6000)]);
		expect(one.rowsRead).toBeLessThan(100);
		expect((await checkedSession()).events).toHaveLength(5001);
	});
}

it("stores a request's largest possible calls", async () => {
	// Every bounded field at its limit, in characters JSON escapes to six bytes.
	const wide = "\u0001".repeat(190);
	await ingest({
		events: Array.from({ length: 1000 }, (_, i) =>
			call(`${wide}${i}`, i, {
				model: wide,
				effort: wide.slice(0, 50),
				serviceTier: wide.slice(0, 50),
				speed: wide.slice(0, 50),
				subagentId: wide,
				attributes: { "app.version": "\u0001".repeat(100) },
			}),
		),
	});
	const { events } = await checkedSession();
	expect(events).toHaveLength(1000);
	expect(events[0]).toMatchObject({
		model: wide,
		attributes: { "app.version": "\u0001".repeat(100) },
	});
});

it("counts a call and an interval once when one request repeats them", async () => {
	await ingest({
		events: [call("req_1", 1), call("req_1", 1, { outputTokens: 9 })],
		agentTime: [sample(0, 1000), sample(0, 9000), sample(60, 500)],
	});
	const { session, events } = await checkedSession();
	expect(events.map((e) => e.outputTokens)).toEqual([70]);
	expect(session.agentTimeMs).toBe(1500);
});

it("keeps what was not reported unknown", async () => {
	await ingest({ agentTime: [sample(0, 0)] });
	expect((await checkedSession()).session).toMatchObject({
		usage: null,
		agentTimeMs: 0,
	});
	await ingest({ productSessionId: "s1", events: [call("req_1", 1)] });
	expect((await checkedSession()).session.agentTimeMs).toBe(0);
});

it("counts each call once when OpenTelemetry and the re-read arrive together", async () => {
	const calls = Array.from({ length: 30 }, (_, i) => call(`req_${i}`, i));
	const times = [0, 60, 120].map((s) => sample(s, 1000 + s));
	await Promise.all([
		ingest({ events: calls }),
		...calls.map((c) => ingest({ events: [c] })),
		...times.map((t) => ingest({ agentTime: [t] })),
		ingest({ events: calls.slice(10) }),
		ingest({ agentTime: times }),
	]);
	const { session, events } = await checkedSession();
	expect(events).toHaveLength(30);
	expect(session.agentTimeMs).toBe(3180);
});

function permutations<T>(items: T[]): T[][] {
	if (items.length <= 1) return [items];
	return items.flatMap((item, i) =>
		permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [
			item,
			...rest,
		]),
	);
}

it("settles on the same Codex calls in any order of arrival", async () => {
	const requests = [
		// Two provisional calls the re-reads cover, one of a model that only
		// OpenTelemetry named, and one call after the last re-read.
		[otel(10), otel(20, { model: "model-z" })],
		[otel(30)],
		[call("resp_1", 10, { outputTokens: 7 })],
		[
			call("resp_1", 10, { outputTokens: 7 }),
			call("resp_2", 20, { outputTokens: 8 }),
		],
	];
	for (const order of permutations(requests)) {
		await db().delete(schema.agentSessions);
		for (const events of order) {
			await ingest({ product: "codex", events });
			await checkedSession();
		}
		// A retry of every request changes nothing.
		for (const events of order) await ingest({ product: "codex", events });
		const { events, session } = await checkedSession();
		expect(events.map((e) => e.requestId)).toEqual([
			otel(30).requestId,
			"resp_1",
			"resp_2",
		]);
		expect(session.usage?.map((u) => [u.model, u.outputTokens])).toEqual([
			["model-a", 85],
		]);
		expect(session.rereadThrough).toEqual(at(20));
	}
});

it("settles on the same Codex calls when they arrive together", async () => {
	const rereads = [5, 10, 20].map((n) =>
		Array.from({ length: n }, (_, i) => call(`resp_${i}`, i)),
	);
	await Promise.all([
		...Array.from({ length: 21 }, (_, i) =>
			ingest({ product: "codex", events: [otel(i)] }),
		),
		...rereads.map((events) => ingest({ product: "codex", events })),
	]);
	const { events, session } = await checkedSession();
	expect(events).toHaveLength(21);
	expect(events.filter((e) => e.requestId.startsWith("otel:"))).toHaveLength(1);
	expect(session.rereadThrough).toEqual(at(19));
});

it("leaves nothing of a request that failed, so its retry counts everything once", async () => {
	await ingest({ events: [call("req_0", 0)], agentTime: [sample(0, 1000)] });
	const before = await checkedSession();
	const request = {
		endedAt: at(900),
		events: Array.from({ length: 1200 }, (_, i) => call(`req_${i}`, i)),
		agentTime: [sample(0, 1000), sample(60, 2000)],
	};
	// D1 fails the transaction after every statement of it has run.
	const failing = createDb({
		prepare: (query: string) => env.DB.prepare(query),
		batch: (statements: D1PreparedStatement[]) =>
			env.DB.batch([
				...statements,
				env.DB.prepare("insert into agent_sessions (id) values (null)"),
			]),
	} as unknown as D1Database);
	await expect(
		ingestAgentSessionBatch(failing, { ...user, batch: batch(request) }),
	).rejects.toThrow();
	expect(await checkedSession()).toEqual(before);

	await ingest(request);
	const { session, events } = await checkedSession();
	expect(events).toHaveLength(1200);
	expect(session).toMatchObject({ endedAt: at(900), agentTimeMs: 3000 });
});

it("keeps calls and totals together while the destination changes", async () => {
	const [acme, beta] = [await workspace("acme"), await workspace("beta")];
	await ingest({ events: [call("req_0", 0), call("req_1", 1)] });
	await Promise.all([
		ingest({ events: [call("req_1", 1), call("req_2", 2)] }),
		ingest({ events: [call("req_3", 3)] }, { workspaceId: acme }),
		ingest({ events: [call("req_4", 4)] }),
	]);
	let current = await checkedSession();
	expect(current.session.workspaceId).toBe(acme);
	expect(current.events).toHaveLength(5);

	await ingest({ events: [call("req_4", 4)] }, { workspaceId: beta });
	current = await checkedSession();
	expect(current.session.workspaceId).toBe(beta);
	expect(current.events).toHaveLength(5);
});

it("adds nothing to a session in an archived workspace", async () => {
	const acme = await workspace("acme");
	await ingest(
		{ events: [call("req_1", 1)], agentTime: [sample(0, 1000)] },
		{ workspaceId: acme },
	);
	const before = await checkedSession();
	await db().update(schema.workspaces).set({ archivedAt: new Date() });
	await ingest({
		events: [call("req_1", 1), call("req_2", 2)],
		agentTime: [sample(60, 1000)],
	});
	expect(await checkedSession()).toEqual(before);
});

it("replaces totals V1 left without calls by the session's own calls", async () => {
	await ingest({});
	const fromV1 = [
		{
			model: "model-a",
			inputTokens: 999,
			outputTokens: 999,
			cacheReadTokens: 999,
			cacheCreationTokens: 999,
		},
	];
	await db().update(schema.agentSessions).set({ usage: fromV1 });
	await ingest({ endedAt: at(60) });
	expect((await db().select().from(schema.agentSessions))[0]?.usage).toEqual(
		fromV1,
	);
	await ingest({ events: [call("req_1", 1)] });
	await ingest({ events: [call("req_2", 2)] });
	expect((await checkedSession()).session.usage?.[0]?.outputTokens).toBe(140);
});
