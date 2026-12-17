import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import type {
	AgentSession,
	AgentSessionModelUsage,
	AgentSessionSummary,
} from "#core";
import { createDb, schema } from "#db";

import { meteredD1 } from "../../../test/d1-meter";
import {
	apiGet,
	apiJson,
	defaultTemplateId,
	issueIngestToken,
	signUpUser,
} from "../../../test/helpers";
import worker from "../index";

// Codex subagents (docs/data-model.md, Codex subagents): whatever arrives, in
// whatever order, a session and its subagents at every depth are one session.

const db = () => createDb(env.DB);

let cookie: string;
let userId: string;
let token: string;
let deviceId: string;
let workspaceId: string;
let projectId: string;

const REPOSITORY = "https://github.com/acme/app.git";

beforeEach(async () => {
	cookie = await signUpUser("ada", "ada@example.com");
	const issued = await issueIngestToken(cookie);
	userId = issued.user.id;
	token = issued.token;
	deviceId = issued.tokenId;
	workspaceId = await createdId("/api/v2/workspaces", "acme");
	projectId = await createdId(
		`/api/v2/workspaces/${workspaceId}/projects`,
		"app",
	);
	await db().insert(schema.githubRepoMappings).values({
		id: "m1",
		repoFullName: "acme/app",
		source: "manual",
		workspaceId,
		projectId,
	});
});

async function createdId(path: string, slug: string): Promise<string> {
	const res = await apiJson("POST", path, { slug, name: slug }, cookie);
	expect(res.status).toBe(201);
	return ((await res.json()) as { id: string }).id;
}

const T0 = Date.parse("2026-12-04T02:00:00Z");
const at = (second: number) => new Date(T0 + second * 1000).toISOString();

/** A request from a device, past the ingest rate limit. */
const post = (path: string, body: unknown, as = token, DB = env.DB) =>
	worker.fetch(
		new Request(`https://example.com${path}`, {
			method: "POST",
			headers: {
				"content-type": "application/json",
				authorization: `Bearer ${as}`,
			},
			body: JSON.stringify(body),
		}) as Parameters<typeof worker.fetch>[0],
		{
			...env,
			DB,
			INGEST_RATE_LIMITER: { limit: async () => ({ success: true }) },
		},
		createExecutionContext(),
	);

/** A call from a session file. */
const call = (requestId: string, second: number, inputTokens: number) => ({
	requestId,
	timestamp: at(second),
	model: "gpt-6.1-sol",
	inputTokens,
	outputTokens: 1,
	cacheReadTokens: 0,
	cacheCreationTokens: 0,
});

/** What a hook sends about a session, or about a subagent of `top`. */
async function hook(
	productSessionId: string,
	body: Record<string, unknown>,
	as = token,
) {
	const res = await post(
		"/api/v2/ingest/agent-sessions",
		{ product: "codex", productSessionId, ...body },
		as,
	);
	expect(res.status).toBe(204);
}

/** Codex's OpenTelemetry export of a session's calls: [second, input tokens]. */
async function otel(conversationId: string, ...calls: [number, number][]) {
	const attributes = (second: number, input: number) =>
		Object.entries({
			"event.name": "codex.sse_event",
			"event.kind": "response.completed",
			"event.timestamp": at(second),
			"conversation.id": conversationId,
			auth_mode: "Chatgpt",
			"user.account_id": "acct-9",
			model: "gpt-6.1-sol",
			input_token_count: String(input),
			output_token_count: "1",
		}).map(([key, value]) => ({ key, value: { stringValue: value } }));
	const res = await post("/api/otlp/v1/logs", {
		resourceLogs: [
			{
				resource: {
					attributes: [
						{ key: "service.name", value: { stringValue: "codex_exec" } },
					],
				},
				scopeLogs: [
					{
						logRecords: calls.map(([second, input]) => ({
							timeUnixNano: "0",
							attributes: attributes(second, input),
						})),
					},
				],
			},
		],
	});
	expect(res.status).toBe(200);
}

const usageOf = (events: (typeof schema.agentSessionEvents.$inferSelect)[]) => {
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
	return byModel.size > 0
		? [...byModel.values()].sort((a, b) => (a.model < b.model ? -1 : 1))
		: null;
};

/**
 * Every row, after checking that each session's tokens equal the stored calls
 * of it and its subagents, and that subagents are one level deep and have no
 * destination.
 */
async function checkedRows() {
	const rows = await db().select().from(schema.agentSessions);
	const events = await db().select().from(schema.agentSessionEvents);
	for (const row of rows) {
		const family = new Set(
			rows
				.filter((r) => r.id === row.id || r.topLevelSessionId === row.id)
				.map((r) => r.id),
		);
		const own = events.filter((e) => family.has(e.agentSessionId));
		expect(row.usage).toEqual(usageOf(own));
		for (const event of events.filter((e) => e.agentSessionId === row.id)) {
			expect(event.workspaceId).toBe(row.workspaceId);
		}
		if (!row.topLevelSessionId) continue;
		const topLevel = rows.find((r) => r.id === row.topLevelSessionId);
		expect(topLevel).toMatchObject({ topLevelSessionId: null, userId });
		expect(row).toMatchObject({ workspaceId: null, projectId: null });
	}
	return rows;
}

async function list(query: string, as = cookie): Promise<AgentSession[]> {
	const res = await apiGet(`/api/v2/agent-sessions?${query}`, as);
	expect(res.status).toBe(200);
	return (await res.json()) as AgentSession[];
}

const inputTokens = (session: AgentSession | undefined) =>
	session?.usage?.reduce((sum, u) => sum + u.inputTokens, 0);

/** The top-level session's own hook: its repository, calls, and turn. */
const topHook = () =>
	hook("top", {
		startedAt: at(0),
		repositoryUrl: REPOSITORY,
		title: "Build it",
		account: { id: "acct-9" },
		events: [call("top_1", 1, 1), call("top_2", 9, 1)],
		turns: [{ startedAt: at(0), endedAt: at(10), durationMs: 9000 }],
	});
const subHook = (id: string, second: number, input: number) =>
	hook(id, {
		topLevelProductSessionId: "top",
		startedAt: at(second - 1),
		account: { id: "acct-9" },
		events: [call(`${id}_1`, second, input)],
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

it("settles on one session in any order of arrival, with or without OpenTelemetry", async () => {
	// The last subagent ends after its top-level session does.
	const hooks = [
		topHook,
		() => subHook("child", 3, 10),
		() => subHook("grandchild", 20, 100),
	];
	const exports = [
		() => otel("top", [1, 1], [9, 1]),
		() => otel("grandchild", [20, 100]),
	];
	for (const requests of [hooks, [...hooks, ...exports]]) {
		for (const order of permutations(requests)) {
			await db().delete(schema.agentSessions);
			for (const request of order) {
				await request();
				await checkedRows();
			}
			// A retry of every request changes nothing.
			for (const request of order) await request();
			expect(await checkedRows()).toHaveLength(3);
			const [session, ...others] = await list("scope=mine");
			expect(others).toEqual([]);
			expect(session).toMatchObject({
				productSessionId: "top",
				title: "Build it",
				workspaceId,
				projectId,
				agent: { product: "codex" },
				agentTimeMs: 9000,
				startedAt: at(0),
				endedAt: at(20),
			});
			expect(inputTokens(session)).toBe(112);
		}
	}
}, 120_000);

it("settles on one session when everything arrives together", async () => {
	const subagents = Array.from({ length: 6 }, (_, i) => `sub_${i}`);
	await Promise.all([
		topHook(),
		...subagents.flatMap((id, i) => [
			otel(id, [i + 2, 10]),
			subHook(id, i + 2, 10),
			otel(id, [i + 30, 1000]),
		]),
		otel("top", [1, 1]),
	]);
	expect(await checkedRows()).toHaveLength(7);
	const [session, ...others] = await list("scope=mine");
	expect(others).toEqual([]);
	expect(inputTokens(session)).toBe(2 + 60 + 6000);
});

it("takes back the calls OpenTelemetry reported for a subagent once its file is read", async () => {
	await topHook();
	await otel("child", [3, 7], [4, 8], [50, 9]);
	expect(await list("scope=mine")).toHaveLength(2);
	await hook("child", {
		topLevelProductSessionId: "top",
		events: [call("child_1", 3, 20), call("child_2", 4, 30)],
	});
	await checkedRows();
	// The re-read's calls, and the one after them.
	expect(inputTokens((await list("scope=mine"))[0])).toBe(2 + 50 + 9);
	// A subagent's later calls count too, and extend the session.
	await otel("child", [60, 5]);
	const [session] = await list("scope=mine");
	expect(inputTokens(session)).toBe(66);
	expect(session?.endedAt).toBe(at(60));
});

it("counts a subagent nobody linked as a session of its own", async () => {
	await topHook();
	await otel("child", [3, 10]);
	expect(
		(await list("scope=mine")).map((s) => [s.productSessionId, s.workspaceId]),
	).toEqual([
		["top", workspaceId],
		["child", null],
	]);
});

it("keeps subagents one level deep, whatever is claimed", async () => {
	await topHook();
	await subHook("child", 3, 10);
	// Claims the child as its top-level session: it belongs to the child's.
	await hook("grandchild", {
		topLevelProductSessionId: "child",
		events: [call("g1", 4, 100)],
	});
	// The top-level session does not become a subagent of one of its own, nor of
	// another session, and a subagent stays where it is.
	await hook("top", { topLevelProductSessionId: "child" });
	await hook("top", { topLevelProductSessionId: "other" });
	await hook("child", { topLevelProductSessionId: "other" });
	const rows = await checkedRows();
	const id = (name: string) =>
		rows.find((r) => r.productSessionId === name)?.id ?? "missing";
	expect(
		Object.fromEntries(
			rows.map((r) => [r.productSessionId, r.topLevelSessionId]),
		),
	).toEqual({
		top: null,
		other: null,
		child: id("top"),
		grandchild: id("top"),
	});

	for (const body of [
		{ product: "codex", topLevelProductSessionId: "x" },
		{ product: "claude_code", topLevelProductSessionId: "top" },
	]) {
		const res = await post("/api/v2/ingest/agent-sessions", {
			productSessionId: "x",
			...body,
		});
		expect(res.status).toBe(400);
	}
});

it("never attaches a subagent to another user's session", async () => {
	await topHook();
	const eve = await signUpUser("eve", "eve@example.com");
	const { token: evesToken } = await issueIngestToken(eve);
	await hook(
		"child",
		{
			topLevelProductSessionId: "top",
			events: [call("child_1", 3, 1000)],
		},
		evesToken,
	);
	expect(inputTokens((await list("scope=mine"))[0])).toBe(2);
	// It went to a session of their own with that id, in Other.
	const [evesSession, ...others] = await list("scope=mine", eve);
	expect(others).toEqual([]);
	expect(evesSession).toMatchObject({
		productSessionId: "top",
		workspaceId: null,
	});
	expect(inputTokens(evesSession)).toBe(1000);
});

it("ignores a destination a subagent names", async () => {
	const other = await createdId("/api/v2/workspaces", "other");
	await topHook();
	await hook("child", {
		topLevelProductSessionId: "top",
		workspaceId: other,
		events: [call("child_1", 3, 10)],
	});
	await hook("child", { workspaceId: other, repositoryUrl: REPOSITORY });
	await checkedRows();
	expect(await list(`workspaceId=${other}`)).toEqual([]);
	expect(await list(`workspaceId=${workspaceId}`)).toHaveLength(1);
});

it("adds nothing to a session in an archived workspace", async () => {
	await topHook();
	await subHook("child", 3, 10);
	await db().update(schema.workspaces).set({ archivedAt: new Date() });
	const before = await checkedRows();
	await otel("child", [30, 5]);
	await subHook("grandchild", 20, 100);
	expect(await checkedRows()).toEqual(before);
});

it("counts subagents in their session wherever sessions are read", async () => {
	await topHook();
	await subHook("child", 3, 10);
	await subHook("grandchild", 4, 100);
	await hook("top", { refs: ["github:acme/app#7"] });
	const rows = await checkedRows();
	const child = rows.find((r) => r.productSessionId === "child");
	const [session] = await list(`workspaceId=${workspaceId}`);
	if (!session || !child) throw new Error("no session");
	const period = "from=2026-12-01&to=2026-12-31";
	const usage = [{ inputTokens: 112, outputTokens: 4 }];

	// Lists: a workspace's, a project's, a device's, Other, and the user's own.
	for (const [query, count] of [
		[`workspaceId=${workspaceId}`, 1],
		[`workspaceId=${workspaceId}&projectId=${projectId}`, 1],
		[`workspaceId=${workspaceId}&noProject=true`, 0],
		[`ingestTokenId=${deviceId}`, 1],
		["destination=other", 0],
		["scope=mine", 1],
	] as const) {
		expect((await list(query)).map(inputTokens), query).toEqual(
			Array(count).fill(112),
		);
		const res = await apiGet(
			`/api/v2/agent-sessions/summary?${query}&${period}`,
			cookie,
		);
		const { groups } = (await res.json()) as AgentSessionSummary;
		expect(
			groups.reduce((sum, row) => sum + row.sessionCount, 0),
			query,
		).toBe(count);
	}

	// One session: a subagent's row is never returned.
	const one = (path: string) =>
		apiGet(`/api/v2/agent-sessions/${path}`, cookie);
	expect(await (await one(session.id)).json()).toMatchObject({ usage });
	expect((await one(child.id)).status).toBe(404);
	expect(
		(
			await apiJson(
				"POST",
				`/api/v2/agent-sessions/${child.id}/assign`,
				{ workspaceId },
				cookie,
			)
		).status,
	).toBe(404);

	// The device and the agents.
	const devices = (await (
		await apiGet("/api/v2/ingest-tokens?includeRevoked=true", cookie)
	).json()) as { id: string; sessionCount: number }[];
	expect(devices.find((d) => d.id === deviceId)?.sessionCount).toBe(1);

	// A project's issue totals.
	const items = await (
		await apiGet(`/api/v2/projects/${projectId}/github-items?${period}`, cookie)
	).json();
	expect(items).toMatchObject([
		{ number: 7, unknownSessions: 0, tokensByAgent: [{ tokens: usage[0] }] },
	]);

	// A report.
	const preview = (await (
		await apiJson(
			"POST",
			"/api/v2/reports/preview",
			{
				templateId: await defaultTemplateId(cookie),
				filters: {
					workspaceIds: [workspaceId],
					dateRange: { from: "2026-12-01", to: "2026-12-31" },
				},
			},
			cookie,
		)
	).json()) as { content: string };
	expect(preview.content.match(/input 112 \/ output 4 tokens/g)).not.toBeNull();
	expect(preview.content).not.toContain("input 10 ");
	expect(preview.content).not.toContain("input 100 ");
});

it("links work logged inside a subagent to its top-level session", async () => {
	await topHook();
	await subHook("child", 3, 10);
	const [session] = await list("scope=mine");
	const child = (await checkedRows()).find(
		(r) => r.productSessionId === "child",
	);
	const log = (link: object) =>
		apiJson(
			"POST",
			"/api/v2/work-entries",
			{
				workspaceId,
				projectId,
				entryDate: "2026-12-04",
				durationMinutes: 30,
				description: "Work",
				...link,
			},
			cookie,
		);
	const res = await log({ productSessionId: "child" });
	expect(res.status).toBe(201);
	const { id } = (await res.json()) as { id: string };
	const linked = (await (
		await apiGet(`/api/v2/work-entries/${id}/agent-sessions`, cookie)
	).json()) as AgentSession[];
	expect(linked.map((s) => s.id)).toEqual([session?.id]);
	expect((await log({ agentSessionIds: [child?.id] })).status).toBe(400);
});

it("carries a subagent's work entries over, and drops where its user put it", async () => {
	await otel("child", [3, 10]);
	const [child] = await list("scope=mine");
	const other = await createdId("/api/v2/workspaces", "other");
	// Until it is linked it is a session of its own, which its user may sort.
	expect(
		(
			await apiJson(
				"POST",
				`/api/v2/agent-sessions/${child?.id}/assign`,
				{ workspaceId: other },
				cookie,
			)
		).status,
	).toBe(204);
	await db().insert(schema.workEntries).values({
		id: "e1",
		userId,
		workspaceId: other,
		entryDate: "2026-12-04",
		durationMinutes: 30,
		description: "Work",
		source: "web",
	});
	await db()
		.insert(schema.workEntryAgentEntries)
		.values({ workEntryId: "e1", agentSessionId: child?.id ?? "" });

	await topHook();
	await subHook("child", 3, 10);
	const rows = await checkedRows();
	const topLevel = rows.find((r) => r.productSessionId === "top");
	expect(topLevel).toMatchObject({ workspaceId, projectId });
	expect(
		(await db().select().from(schema.workEntryAgentEntries)).map(
			(l) => l.agentSessionId,
		),
	).toEqual([topLevel?.id]);
	expect(await list(`workspaceId=${other}`)).toEqual([]);
});

it("moves and deletes subagents with their session", async () => {
	// No repository yet, so the session waits in Other.
	await hook("top", { events: [call("top_1", 1, 1)] });
	await subHook("child", 3, 10);
	const [session] = await list("destination=other");
	expect(inputTokens(session)).toBe(11);
	await apiJson(
		"POST",
		`/api/v2/agent-sessions/${session?.id}/assign`,
		{ workspaceId, projectId },
		cookie,
	);
	await checkedRows();
	expect(await list("destination=other")).toEqual([]);
	expect(inputTokens((await list(`workspaceId=${workspaceId}`))[0])).toBe(11);

	const deleted = await apiJson(
		"POST",
		"/api/v2/agent-sessions/delete",
		{ ingestTokenId: deviceId },
		cookie,
	);
	expect(await deleted.json()).toEqual({ count: 1 });
	expect(await db().select().from(schema.agentSessions)).toEqual([]);
	expect(await db().select().from(schema.agentSessionEvents)).toEqual([]);
});

it("stores a subagent of 5,000 calls within the Free query limit, reading no other call", async () => {
	await topHook();
	const send = async (
		id: string,
		events: ReturnType<typeof call>[],
	): Promise<ReturnType<typeof meteredD1>["usage"]> => {
		const { db: metered, usage } = meteredD1();
		const res = await post(
			"/api/v2/ingest/agent-sessions",
			{
				product: "codex",
				productSessionId: id,
				topLevelProductSessionId: "top",
				events,
			},
			token,
			metered,
		);
		expect(res.status).toBe(204);
		return usage;
	};
	const calls = Array.from({ length: 5000 }, (_, i) => call(`c_${i}`, i, 1));
	expect((await send("child", calls)).queries).toBeLessThanOrEqual(50);
	await checkedRows();
	const again = await send("child", calls);
	expect(again.rowsWritten).toBeLessThan(20);

	// One more call, a provisional call it replaces, and a sibling's first.
	await otel("child", [5999, 4]);
	expect((await send("child", [call("c_new", 6000, 1)])).rowsRead).toBeLessThan(
		100,
	);
	expect((await send("sibling", [call("s_1", 5, 1)])).rowsRead).toBeLessThan(
		100,
	);
	await checkedRows();
	expect(inputTokens((await list("scope=mine"))[0])).toBe(5004);
});
