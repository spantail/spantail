import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, expect, it, vi } from "vitest";
import {
	type AgentSession,
	type AgentSessionCall,
	agentSessionCallSchema,
} from "#core";
import { createDb, schema } from "#db";

import { type D1Usage, meteredD1 } from "../../../test/d1-meter";
import {
	apiGet,
	apiJson,
	issueIngestToken,
	signUpUser,
} from "../../../test/helpers";
import worker from "../index";

// A session's model calls one by one (docs/data-model.md, Model calls): the
// facts each product reports, the same whichever path brought them first.

const db = () => createDb(env.DB);

// Trying every order of arrival takes many requests.
vi.setConfig({ testTimeout: 30_000 });

let cookie: string;
let token: string;
beforeEach(async () => {
	cookie = await signUpUser("ada", "ada@example.com");
	token = (await issueIngestToken(cookie)).token;
});

const T0 = Date.parse("2026-12-04T02:00:00Z");
const at = (ms: number) => new Date(T0 + ms).toISOString();

/** Sends a request from a device, past the rate limit, and what it cost D1. */
async function send(
	path: string,
	body: unknown,
): Promise<{ status: number; usage: D1Usage }> {
	const { db: metered, usage } = meteredD1();
	const res = await worker.fetch(
		new Request(`https://example.com${path}`, {
			method: "POST",
			headers: {
				"content-type": "application/json",
				authorization: `Bearer ${token}`,
			},
			body: JSON.stringify(body),
		}) as Parameters<typeof worker.fetch>[0],
		{
			...env,
			DB: metered,
			INGEST_RATE_LIMITER: { limit: async () => ({ success: true }) },
		},
		createExecutionContext(),
	);
	return { status: res.status, usage };
}

async function post(path: string, body: unknown): Promise<D1Usage> {
	const { status, usage } = await send(path, body);
	expect(status).toBeLessThan(300);
	return usage;
}

const otlp = (service: string, records: Record<string, string | number>[]) =>
	post("/api/otlp/v1/logs", {
		resourceLogs: [
			{
				resource: {
					attributes: [
						{ key: "service.name", value: { stringValue: service } },
					],
				},
				scopeLogs: [
					{
						logRecords: records.map((attributes) => ({
							timeUnixNano: `${Date.parse(String(attributes["event.timestamp"]))}000000`,
							attributes: Object.entries(attributes).map(([key, value]) => ({
								key,
								value:
									typeof value === "number"
										? { intValue: String(value) }
										: { stringValue: value },
							})),
						})),
					},
				],
			},
		],
	});

const hook = (body: Record<string, unknown>) =>
	post("/api/v2/ingest/agent-sessions", body);

/** Claude Code's `api_request` event, as version 2.1.347 exports it. */
const claudeRequest = (
	requestId: string,
	ms: number,
	extra: Record<string, string | number> = {},
) => ({
	"event.name": "api_request",
	"event.timestamp": at(ms),
	"session.id": "s1",
	model: "claude-opus-5-5",
	input_tokens: 11,
	output_tokens: 30,
	cache_read_tokens: 0,
	cache_creation_tokens: 0,
	duration_ms: 187,
	ttft_ms: 129,
	request_id: requestId,
	speed: "normal",
	query_source: "sdk",
	effort: "high",
	...extra,
});

/** The same call, as its transcript has it. */
const claudeCall = (
	requestId: string,
	ms: number,
	extra: Record<string, unknown> = {},
) => ({
	requestId,
	timestamp: at(ms),
	model: "claude-opus-5-5",
	inputTokens: 11,
	outputTokens: 30,
	cacheReadTokens: 0,
	cacheCreationTokens: 0,
	reasoningOutputTokens: 9,
	effort: "high",
	serviceTier: "standard",
	speed: "standard",
	...extra,
});

/** Codex's completion event, as version 0.177.4 exports it. */
const codexCompleted = (
	ms: number,
	ttft: number,
	output = 20,
	conversation = "c1",
) => ({
	"event.name": "codex.sse_event",
	"event.kind": "response.completed",
	"event.timestamp": at(ms),
	"conversation.id": conversation,
	model: "gpt-6.1-sol",
	input_token_count: "1000",
	cached_token_count: 100,
	cache_write_token_count: 0,
	output_token_count: String(output),
	reasoning_token_count: 7,
	ttft_ms: ttft,
	model_reasoning_effort: "high",
});

/** The same call, as its session file has it. */
const codexCall = (requestId: string, ms: number, outputTokens = 20) => ({
	requestId,
	timestamp: at(ms),
	model: "gpt-6.1-sol",
	inputTokens: 900,
	outputTokens,
	cacheReadTokens: 100,
	cacheCreationTokens: 0,
	reasoningOutputTokens: 7,
	effort: "high",
	serviceTier: "default",
});

const codexHook = (
	events: ReturnType<typeof codexCall>[],
	extra: Record<string, unknown> = {},
) => hook({ product: "codex", productSessionId: "c1", events, ...extra });

async function theSession(): Promise<AgentSession> {
	const res = await apiGet("/api/v2/agent-sessions?scope=mine", cookie);
	const sessions = (await res.json()) as AgentSession[];
	expect(sessions).toHaveLength(1);
	return sessions[0] as AgentSession;
}

/** The only session's calls, after checking that they add up to its tokens. */
async function checkedCalls(): Promise<AgentSessionCall[]> {
	const session = await theSession();
	const res = await apiGet(
		`/api/v2/agent-sessions/${session.id}/calls?limit=1000`,
		cookie,
	);
	expect(res.status).toBe(200);
	const calls = agentSessionCallSchema
		.strict()
		.array()
		.parse(await res.json());
	for (const kind of [
		"inputTokens",
		"outputTokens",
		"cacheReadTokens",
		"cacheCreationTokens",
	] as const) {
		expect(calls.reduce((sum, call) => sum + call[kind], 0)).toBe(
			(session.usage ?? []).reduce((sum, model) => sum + model[kind], 0),
		);
	}
	return calls;
}

function permutations<T>(items: T[]): T[][] {
	if (items.length <= 1) return [items];
	return items.flatMap((item, i) =>
		permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [
			item,
			...rest,
		]),
	);
}

/** Every order of the requests, then each again, ends with the same calls. */
async function inEveryOrder(
	requests: (() => Promise<unknown>)[],
	check: (calls: AgentSessionCall[]) => void,
) {
	for (const order of permutations(requests)) {
		await db().delete(schema.agentSessions);
		for (const request of order) await request();
		check(await checkedCalls());
		for (const request of order) await request();
		check(await checkedCalls());
	}
}

it("gives a Claude Code call the facts of both paths, whichever came first", async () => {
	await inEveryOrder(
		[
			() =>
				otlp("claude-code", [
					claudeRequest("req_1", 1007),
					claudeRequest("req_2", 2003, { agent_id: "a1ad3e58" }),
				]),
			() =>
				hook({
					product: "claude_code",
					productSessionId: "s1",
					events: [
						claudeCall("req_1", 1000),
						claudeCall("req_2", 2000, { subagentId: "a1ad3e58" }),
					],
				}),
		],
		(calls) =>
			expect(calls).toEqual([
				{
					requestId: "req_1",
					timestamp: at(1000),
					model: "claude-opus-5-5",
					inputTokens: 11,
					outputTokens: 30,
					cacheReadTokens: 0,
					cacheCreationTokens: 0,
					reasoningOutputTokens: 9,
					effort: "high",
					serviceTier: "standard",
					speed: "standard",
					subagentId: null,
					durationMs: 187,
					timeToFirstChunkMs: 129,
				},
				expect.objectContaining({
					requestId: "req_2",
					timestamp: at(2000),
					subagentId: "a1ad3e58",
				}),
			]),
	);
});

it("moves a Claude Code call to the earlier time without moving the session", async () => {
	const transcript = () =>
		hook({
			product: "claude_code",
			productSessionId: "s1",
			startedAt: at(0),
			endedAt: at(5000),
			events: [claudeCall("req_1", 1000)],
		});
	const exported = () =>
		otlp("claude-code", [
			{ ...claudeRequest("req_1", 1007) },
			{
				"event.name": "user_prompt",
				"event.timestamp": at(0),
				"session.id": "s1",
			},
		]);
	const seen: unknown[] = [];
	for (const order of [
		[transcript, exported],
		[exported, transcript],
	]) {
		await db().delete(schema.agentSessions);
		for (const request of order) await request();
		const { startedAt, endedAt, usage } = await theSession();
		seen.push({ startedAt, endedAt, usage });
	}
	expect(seen[0]).toMatchObject({ startedAt: at(0), endedAt: at(5000) });
	expect(seen[1]).toEqual(seen[0]);

	// The session keeps the later time as its end even when a call loses it.
	await db().delete(schema.agentSessions);
	await otlp("claude-code", [claudeRequest("req_1", 1007)]);
	const before = await theSession();
	await hook({
		product: "claude_code",
		productSessionId: "s1",
		startedAt: at(1007),
		events: [claudeCall("req_1", 1000)],
	});
	const after = await theSession();
	expect(after.endedAt).toBe(before.endedAt);
	expect(after.usage).toEqual(before.usage);
	expect((await checkedCalls())[0]?.timestamp).toBe(at(1000));
});

it("leaves a fact that was not reported unknown, and keeps a reported 0", async () => {
	const bare = claudeCall("req_1", 1000, { reasoningOutputTokens: 0 });
	const { effort: _, serviceTier: __, speed: ___, ...events } = bare;
	await hook({
		product: "claude_code",
		productSessionId: "s1",
		events: [events],
	});
	expect(await checkedCalls()).toEqual([
		expect.objectContaining({
			reasoningOutputTokens: 0,
			effort: null,
			serviceTier: null,
			speed: null,
			subagentId: null,
			durationMs: null,
			timeToFirstChunkMs: null,
		}),
	]);
});

it("drops an exported fact out of bounds, not its call", async () => {
	await otlp("claude-code", [
		claudeRequest("req_1", 1000, {
			effort: "x".repeat(51),
			agent_id: "a".repeat(201),
			duration_ms: -1,
			ttft_ms: 24 * 60 * 60 * 1000 + 1,
		}),
	]);
	expect(await checkedCalls()).toEqual([
		expect.objectContaining({
			requestId: "req_1",
			effort: null,
			subagentId: null,
			durationMs: null,
			timeToFirstChunkMs: null,
		}),
	]);
});

it("refuses a call's fact out of bounds, or a Codex call's subagent", async () => {
	const refused = async (product: string, event: object) =>
		(
			await send("/api/v2/ingest/agent-sessions", {
				product,
				productSessionId: "s1",
				events: [event],
			})
		).status;
	for (const extra of [
		{ effort: "x".repeat(51) },
		{ effort: "" },
		{ reasoningOutputTokens: -1 },
		{ subagentId: "a".repeat(201) },
		{ durationMs: 5 },
	]) {
		expect(await refused("claude_code", claudeCall("req_1", 0, extra))).toBe(
			400,
		);
	}
	expect(
		await refused("codex", { ...codexCall("resp_1", 0), subagentId: "a" }),
	).toBe(400);
});

it("carries Codex's time to first chunk over to the re-read call, in any order", async () => {
	await inEveryOrder(
		[
			() => otlp("codex_exec", [codexCompleted(1000, 111)]),
			() =>
				otlp("codex_exec", [
					// Same tokens as the first, but far from it.
					codexCompleted(3000, 333),
					// Its session file has not been re-read yet.
					codexCompleted(9000, 999),
				]),
			() => codexHook([codexCall("resp_1", 1002)]),
			// What a hook sends is all there is up to that point.
			() =>
				codexHook([
					codexCall("resp_1", 1002),
					codexCall("resp_2", 2002, 21),
					codexCall("resp_3", 3025),
				]),
		],
		(calls) =>
			expect(
				calls.map((c) => [c.requestId, c.timeToFirstChunkMs, c.serviceTier]),
			).toEqual([
				["resp_1", 111, "default"],
				// Never exported.
				["resp_2", null, "default"],
				["resp_3", 333, "default"],
				[null, 999, null],
			]),
	);
});

it("picks no Codex call when more than one could be it, in any order", async () => {
	// Two exports within a second of one call.
	await inEveryOrder(
		[
			() => otlp("codex_exec", [codexCompleted(1000, 111)]),
			() => otlp("codex_exec", [codexCompleted(1300, 222)]),
			() => codexHook([codexCall("resp_1", 1301)]),
		],
		(calls) =>
			expect(calls.map((c) => [c.requestId, c.timeToFirstChunkMs])).toEqual([
				["resp_1", null],
			]),
	);
	// Two calls within a second, sent together or apart; a third is clear.
	await inEveryOrder(
		[
			() => otlp("codex_exec", [codexCompleted(1000, 111)]),
			() =>
				otlp("codex_exec", [
					codexCompleted(1500, 222),
					codexCompleted(4000, 444),
				]),
			() => codexHook([codexCall("resp_1", 1002)]),
			() =>
				codexHook([
					codexCall("resp_1", 1002),
					codexCall("resp_2", 1502),
					codexCall("resp_3", 4001),
				]),
		],
		(calls) =>
			expect(calls.map((c) => [c.requestId, c.timeToFirstChunkMs])).toEqual([
				["resp_1", null],
				["resp_2", null],
				["resp_3", 444],
			]),
	);
});

it("does not match Codex calls with other tokens, too far apart, or past another call", async () => {
	await inEveryOrder(
		[
			() =>
				otlp("codex_exec", [
					codexCompleted(1000, 111, 21),
					codexCompleted(3000, 333),
					// The next call in the file is another one.
					codexCompleted(6000, 666),
				]),
			() =>
				codexHook([
					codexCall("resp_1", 1002, 22),
					codexCall("resp_2", 4001),
					codexCall("resp_3", 6002, 23),
				]),
			() =>
				codexHook([
					codexCall("resp_1", 1002, 22),
					codexCall("resp_2", 4001),
					codexCall("resp_3", 6002, 23),
					codexCall("resp_4", 6500),
				]),
		],
		(calls) =>
			expect(calls.map((c) => [c.requestId, c.timeToFirstChunkMs])).toEqual([
				["resp_1", null],
				["resp_2", null],
				["resp_3", null],
				["resp_4", null],
			]),
	);
});

it("lists a Codex session's subagents' calls among its own, each by its subagent", async () => {
	await inEveryOrder(
		[
			() =>
				codexHook([codexCall("resp_1", 1000), codexCall("resp_4", 4000, 24)]),
			() =>
				codexHook([codexCall("resp_2", 2000, 22)], {
					productSessionId: "sub-1",
					topLevelProductSessionId: "c1",
				}),
			() =>
				codexHook([codexCall("resp_3", 3000, 23)], {
					productSessionId: "sub-2",
					topLevelProductSessionId: "c1",
				}),
			() => otlp("codex_exec", [codexCompleted(2999, 333, 23, "sub-2")]),
		],
		(calls) =>
			expect(
				calls.map((c) => [c.requestId, c.subagentId, c.timeToFirstChunkMs]),
			).toEqual([
				["resp_1", null, null],
				["resp_2", "sub-1", null],
				["resp_3", "sub-2", 333],
				["resp_4", null, null],
			]),
	);
	const [subagent] = await db()
		.select()
		.from(schema.agentSessions)
		.then((rows) => rows.filter((r) => r.productSessionId === "sub-1"));
	const res = await apiGet(
		`/api/v2/agent-sessions/${subagent?.id}/calls`,
		cookie,
	);
	expect(res.status).toBe(404);
});

it("pages through calls of the same time in one order", async () => {
	const ids = ["req_c", "req_a", "req_e", "req_b", "req_d"];
	await hook({
		product: "claude_code",
		productSessionId: "s1",
		events: [
			...ids.map((id) => claudeCall(id, 1000)),
			claudeCall("req_first", 0),
		],
	});
	const { id } = await theSession();
	const pages: (string | null)[] = [];
	for (let offset = 0; offset < 8; offset += 2) {
		const res = await apiGet(
			`/api/v2/agent-sessions/${id}/calls?limit=2&offset=${offset}`,
			cookie,
		);
		pages.push(
			...((await res.json()) as AgentSessionCall[]).map((c) => c.requestId),
		);
	}
	expect(pages).toEqual(["req_first", ...[...ids].sort()]);
	for (const query of ["limit=0", "limit=1001", "offset=-1", "sort=x"]) {
		const res = await apiGet(
			`/api/v2/agent-sessions/${id}/calls?${query}`,
			cookie,
		);
		expect(res.status).toBe(400);
	}
});

it("answers 404 to whoever cannot read the session", async () => {
	await hook({
		product: "claude_code",
		productSessionId: "s1",
		events: [claudeCall("req_1", 0)],
	});
	const { id } = await theSession();
	const path = `/api/v2/agent-sessions/${id}/calls`;
	const other = await signUpUser("bob", "bob@example.com");
	expect((await apiGet(path, cookie)).status).toBe(200);
	expect((await apiGet(path, other)).status).toBe(404);
	expect((await apiGet(path, "")).status).toBe(401);
	expect(
		(await apiGet("/api/v2/agent-sessions/missing/calls", cookie)).status,
	).toBe(404);

	// In a workspace: its members only as far as they read the session.
	const create = async (url: string, slug: string) =>
		(
			(await (
				await apiJson("POST", url, { slug, name: slug }, cookie)
			).json()) as { id: string }
		).id;
	const workspaceId = await create("/api/v2/workspaces", "acme");
	const projectId = await create(
		`/api/v2/workspaces/${workspaceId}/projects`,
		"app",
	);
	await db().update(schema.agentSessions).set({ workspaceId, projectId });
	const bob = (await db().select().from(schema.user)).find(
		(u) => u.email === "bob@example.com",
	);
	await db()
		.insert(schema.workspaceMembers)
		.values({ workspaceId, userId: bob?.id ?? "", role: "member" });
	expect((await apiGet(path, other)).status).toBe(404);
	await db()
		.insert(schema.projectMembers)
		.values({ projectId, userId: bob?.id ?? "" });
	expect((await apiGet(path, other)).status).toBe(200);
});

it("matches a late Codex export in a long session without reading its calls", async () => {
	await codexHook(
		Array.from({ length: 5000 }, (_, i) =>
			codexCall(`resp_${i}`, i * 10_000 + 2),
		),
	);
	const late = await otlp("codex_exec", [codexCompleted(20_000_000, 555)]);
	expect(late.rowsRead).toBeLessThan(100);
	const again = await otlp("codex_exec", [codexCompleted(20_000_000, 555)]);
	expect(again.rowsWritten).toBeLessThan(late.rowsWritten);
	const { id } = await theSession();
	const res = await apiGet(
		`/api/v2/agent-sessions/${id}/calls?limit=1&offset=2000`,
		cookie,
	);
	expect(await res.json()).toEqual([
		expect.objectContaining({
			requestId: "resp_2000",
			timeToFirstChunkMs: 555,
		}),
	]);
});
