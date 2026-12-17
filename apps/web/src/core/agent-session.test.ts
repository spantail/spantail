import { describe, expect, it } from "vitest";

import {
	AgentExportTooLargeError,
	type AgentSessionSummaryFact,
	agentSessionBranchesSchema,
	agentSessionTokenTotals,
	buildAgentSessionSummary,
	listAgentSessionsQuerySchema,
	MAX_RECORDS_PER_EXPORT,
	mapClaudeCodeLogs,
	mapClaudeCodeMetrics,
	mapCodexLogs,
} from "./agent-session";
import type {
	OtlpAttributeValue,
	OtlpLogRecord,
	OtlpResourceLogs,
	OtlpResourceMetrics,
} from "./otlp";

const NOW = new Date("2026-12-04T03:00:00Z");
const nanos = (iso: string) => `${Date.parse(iso)}000000`;
const attrs = (o: Record<string, OtlpAttributeValue>) =>
	new Map(Object.entries(o));
const claude = attrs({ "service.name": "claude-code" });

const common = {
	"session.id": "s1",
	"user.email": "someone@example.com",
	"user.account_id": "acct-1",
	"user.account_uuid": "uuid-1",
	"organization.id": "org-1",
	"anthropic.provider": "firstParty",
	"anthropic.plan": "team",
	"anthropic.seat_type": "premium",
	"host.name": "laptop.local",
	"vcs.repository.url.full": "https://user:pw@GitHub.com/acme/app.git?x=1#y",
};

function apiRequest(
	at: string,
	requestId: string,
	extra: Record<string, OtlpAttributeValue> = {},
) {
	return {
		timeUnixNano: nanos(at),
		eventName: null,
		body: "claude_code.api_request",
		attributes: attrs({
			...common,
			"event.name": "api_request",
			model: "claude-opus-5-5",
			input_tokens: 2,
			output_tokens: 77,
			cache_read_tokens: 100,
			cache_creation_tokens: 50,
			cost_usd: 0.2,
			request_id: requestId,
			...extra,
		}),
	};
}

function logs(
	records: OtlpResourceLogs["records"],
	resource = claude,
): OtlpResourceLogs[] {
	return [{ resource, records }];
}

/** The facts of a call an export said nothing of. */
const UNKNOWN = {
	reasoningOutputTokens: null,
	effort: null,
	serviceTier: null,
	speed: null,
	subagentId: null,
	durationMs: null,
	timeToFirstChunkMs: null,
};

describe("mapClaudeCodeLogs", () => {
	it("maps each api_request to an event and keeps only known facts", () => {
		const [batch, ...rest] = mapClaudeCodeLogs(
			logs([
				{
					timeUnixNano: nanos("2026-12-04T02:40:00Z"),
					eventName: null,
					body: "claude_code.user_prompt",
					attributes: attrs({ ...common, prompt: "a secret prompt" }),
				},
				apiRequest("2026-12-04T02:41:00Z", "req_1", {
					"app.version": "2.1.336",
					tool_input: "rm -rf /",
				}),
				// A subagent's call shares the session id and is rolled in.
				apiRequest("2026-12-04T02:42:00Z", "req_2", {
					agent_id: "sub-1",
					query_source: "subagent",
					model: "claude-haiku-5-5",
				}),
			]),
			NOW,
		);
		expect(rest).toEqual([]);
		expect(batch).toEqual({
			product: "claude_code",
			productSessionId: "s1",
			startedAt: new Date("2026-12-04T02:40:00Z"),
			endedAt: new Date("2026-12-04T02:42:00Z"),
			repositoryUrl: "https://github.com/acme/app",
			providerAccount: {
				provider: "firstParty",
				accountId: "acct-1",
				accountUuid: "uuid-1",
				organizationId: "org-1",
				plan: "team",
			},
			events: [
				{
					requestId: "req_1",
					timestamp: new Date("2026-12-04T02:41:00Z"),
					model: "claude-opus-5-5",
					inputTokens: 2,
					outputTokens: 77,
					cacheReadTokens: 100,
					cacheCreationTokens: 50,
					...UNKNOWN,
					attributes: { "app.version": "2.1.336" },
				},
				{
					requestId: "req_2",
					timestamp: new Date("2026-12-04T02:42:00Z"),
					model: "claude-haiku-5-5",
					inputTokens: 2,
					outputTokens: 77,
					cacheReadTokens: 100,
					cacheCreationTokens: 50,
					...UNKNOWN,
					subagentId: "sub-1",
					attributes: null,
				},
			],
			agentTime: [],
		});
		expect(JSON.stringify(batch)).not.toMatch(
			/secret|rm -rf|someone@|laptop|premium|0\.2/,
		);
	});

	it("recognizes the event by its event.name attribute or event_name", () => {
		const byAttr = { ...apiRequest("2026-12-04T02:41:00Z", "a"), body: null };
		const byField = {
			...apiRequest("2026-12-04T02:41:00Z", "b"),
			body: null,
			eventName: "claude_code.api_request",
		};
		const [batch] = mapClaudeCodeLogs(logs([byAttr, byField]), NOW);
		expect(batch?.events.map((e) => e.requestId)).toEqual(["a", "b"]);
	});

	it("ignores other services and drops out-of-bounds records", () => {
		expect(
			mapClaudeCodeLogs(
				logs(
					[apiRequest("2026-12-04T02:41:00Z", "r")],
					attrs({ "service.name": "codex" }),
				),
				NOW,
			),
		).toEqual([]);
		const [batch] = mapClaudeCodeLogs(
			logs([
				apiRequest("2026-12-04T02:41:00Z", "ok"),
				apiRequest("2026-12-04T02:41:00Z", "neg", { input_tokens: -1 }),
				apiRequest("2026-12-04T02:41:00Z", "x".repeat(201)),
				apiRequest("2026-12-04T02:41:00Z", "nomodel", { model: "" }),
				// In the future beyond clock skew, and before Spantail existed.
				apiRequest("2027-01-01T00:00:00Z", "future"),
				apiRequest("2019-01-01T00:00:00Z", "past"),
			]),
			NOW,
		);
		expect(batch?.events.map((e) => e.requestId)).toEqual(["ok"]);
	});

	it("keeps sessions apart and caps the records per request", () => {
		const two = mapClaudeCodeLogs(
			logs([
				apiRequest("2026-12-04T02:41:00Z", "r1"),
				apiRequest("2026-12-04T02:41:00Z", "r2", { "session.id": "s2" }),
			]),
			NOW,
		);
		expect(two.map((b) => b.productSessionId)).toEqual(["s1", "s2"]);

		const many = Array.from({ length: MAX_RECORDS_PER_EXPORT + 1 }, (_, i) =>
			apiRequest("2026-12-04T02:41:00Z", `r${i}`),
		);
		expect(() => mapClaudeCodeLogs(logs(many), NOW)).toThrow(
			AgentExportTooLargeError,
		);
	});
});

describe("mapClaudeCodeMetrics", () => {
	const point = (
		start: string,
		end: string,
		value: number,
		extra: Record<string, OtlpAttributeValue> = {},
	) => ({
		startTimeUnixNano: nanos(start),
		timeUnixNano: nanos(end),
		value,
		attributes: attrs({ "session.id": "s1", ...extra }),
	});
	const metrics = (
		list: OtlpResourceMetrics["metrics"],
	): OtlpResourceMetrics[] => [{ resource: claude, metrics: list }];

	it("takes agent time from type=cli and the start from session.count", () => {
		const [batch] = mapClaudeCodeMetrics(
			metrics([
				{
					name: "claude_code.session.count",
					temporality: "delta",
					points: [point("2026-12-04T02:39:00Z", "2026-12-04T02:45:00Z", 1)],
				},
				{
					name: "claude_code.active_time.total",
					temporality: "delta",
					points: [
						point("2026-12-04T02:40:00Z", "2026-12-04T02:45:00Z", 2.1444, {
							type: "cli",
						}),
						point("2026-12-04T02:40:00Z", "2026-12-04T02:45:00Z", 30, {
							type: "user",
						}),
					],
				},
				{
					name: "claude_code.token.usage",
					temporality: "delta",
					points: [point("2026-12-04T02:40:00Z", "2026-12-04T02:45:00Z", 999)],
				},
			]),
			NOW,
		);
		expect(batch).toMatchObject({
			productSessionId: "s1",
			startedAt: new Date("2026-12-04T02:39:00Z"),
			endedAt: null,
			events: [],
			agentTime: [
				{
					startTimeUnixNano: nanos("2026-12-04T02:40:00Z"),
					timeUnixNano: nanos("2026-12-04T02:45:00Z"),
					durationMs: 2144,
				},
			],
		});
	});

	it("does not add up cumulative agent time", () => {
		const batches = mapClaudeCodeMetrics(
			metrics([
				{
					name: "claude_code.active_time.total",
					temporality: "cumulative",
					points: [
						point("2026-12-04T02:40:00Z", "2026-12-04T02:45:00Z", 10, {
							type: "cli",
						}),
					],
				},
			]),
			NOW,
		);
		expect(batches).toEqual([]);
	});

	it("drops implausible agent time", () => {
		const batches = mapClaudeCodeMetrics(
			metrics([
				{
					name: "claude_code.active_time.total",
					temporality: "delta",
					points: [
						point("2026-12-04T02:40:00Z", "2026-12-04T02:45:00Z", -1, {
							type: "cli",
						}),
						point("2026-12-04T02:40:00Z", "2026-12-04T02:45:00Z", 90_000, {
							type: "cli",
						}),
					],
				},
			]),
			NOW,
		);
		expect(batches).toEqual([]);
	});
});

describe("agentSessionTokenTotals", () => {
	it("sums every model's kinds, and keeps unknown usage unknown", () => {
		expect(
			agentSessionTokenTotals([
				{
					model: "a",
					inputTokens: 1,
					outputTokens: 2,
					cacheReadTokens: 3,
					cacheCreationTokens: 4,
				},
				{
					model: "b",
					inputTokens: 10,
					outputTokens: 20,
					cacheReadTokens: 30,
					cacheCreationTokens: 40,
				},
			]),
		).toEqual({
			inputTokens: 11,
			outputTokens: 22,
			cacheReadTokens: 33,
			cacheCreationTokens: 44,
			totalTokens: 110,
		});
		expect(agentSessionTokenTotals(null)).toBeNull();
	});
});

describe("listAgentSessionsQuerySchema", () => {
	it("takes exactly one of a workspace or Other", () => {
		expect(
			listAgentSessionsQuerySchema.parse({ destination: "other" }),
		).toMatchObject({ destination: "other", limit: 50, offset: 0 });
		expect(
			listAgentSessionsQuerySchema.parse({ workspaceId: "ws" }),
		).toMatchObject({ workspaceId: "ws" });
		for (const query of [
			{},
			{ destination: "workspace" },
			{ workspaceId: "ws", destination: "other" },
			{ destination: "other", projectId: "p" },
		]) {
			expect(listAgentSessionsQuerySchema.safeParse(query).success).toBe(false);
		}
	});
});

describe("agentSessionBranchesSchema", () => {
	it("bounds the branch list", () => {
		expect(agentSessionBranchesSchema.safeParse(["main"]).success).toBe(true);
		expect(agentSessionBranchesSchema.safeParse([""]).success).toBe(false);
		expect(
			agentSessionBranchesSchema.safeParse(Array(21).fill("b")).success,
		).toBe(false);
	});
});

describe("mapCodexLogs", () => {
	const codexCommon = {
		"conversation.id": "c1",
		"app.version": "0.167.0",
		auth_mode: "Chatgpt",
		originator: "codex_exec",
		"user.account_id": "acct-9",
		"user.email": "someone@example.com",
		"terminal.type": "xterm",
		model: "gpt-6.1-sol",
	};
	// Codex leaves the record time unset and reports it as an attribute.
	const record = (name: string, at: string, extra = {}) => ({
		timeUnixNano: "0",
		eventName: "event otel/src/events/session_telemetry.rs:1143",
		body: null,
		attributes: attrs({
			"event.name": name,
			"event.timestamp": at,
			...codexCommon,
			...extra,
		}),
	});
	const completed = (at: string, extra = {}) =>
		record("codex.sse_event", at, {
			"event.kind": "response.completed",
			input_token_count: "25627",
			output_token_count: "29",
			cached_token_count: "13696",
			cache_write_token_count: "0",
			reasoning_token_count: "0",
			tool_token_count: "25656",
			...extra,
		});
	const logs = (...records: OtlpLogRecord[]): OtlpResourceLogs[] => [
		{ resource: attrs({ "service.name": "codex_exec" }), records },
	];

	it("maps a conversation's model calls to disjoint buckets", () => {
		const [batch] = mapCodexLogs(
			logs(
				record("codex.conversation_starts", "2026-12-04T02:46:58.750Z", {
					provider_name: "OpenAI",
					mcp_servers: "context7",
					approval_policy: "never",
				}),
				completed("2026-12-04T02:47:04.297Z"),
				completed("2026-12-04T02:47:06.336Z", {
					input_token_count: "25714",
					output_token_count: "5",
					cached_token_count: "25472",
				}),
			),
			NOW,
		);
		expect(batch).toEqual({
			product: "codex",
			productSessionId: "c1",
			startedAt: new Date("2026-12-04T02:46:58.750Z"),
			endedAt: new Date("2026-12-04T02:47:06.336Z"),
			repositoryUrl: null,
			providerAccount: {
				accountId: "acct-9",
				authMode: "Chatgpt",
			},
			events: [
				{
					requestId: "otel:2026-12-04T02:47:04.297Z",
					timestamp: new Date("2026-12-04T02:47:04.297Z"),
					model: "gpt-6.1-sol",
					inputTokens: 25627 - 13696,
					outputTokens: 29,
					cacheReadTokens: 13696,
					cacheCreationTokens: 0,
					...UNKNOWN,
					// Reported as 0, so known.
					reasoningOutputTokens: 0,
					attributes: { "app.version": "0.167.0" },
				},
				{
					requestId: "otel:2026-12-04T02:47:06.336Z",
					timestamp: new Date("2026-12-04T02:47:06.336Z"),
					model: "gpt-6.1-sol",
					inputTokens: 25714 - 25472,
					outputTokens: 5,
					cacheReadTokens: 25472,
					cacheCreationTokens: 0,
					...UNKNOWN,
					reasoningOutputTokens: 0,
					attributes: { "app.version": "0.167.0" },
				},
			],
			agentTime: [],
		});
	});

	it("reads cache writes as part of the input count", () => {
		const [batch] = mapCodexLogs(
			logs(
				completed("2026-12-04T02:47:04.297Z", {
					input_token_count: "1000",
					cached_token_count: "600",
					cache_write_token_count: "300",
				}),
			),
			NOW,
		);
		expect(batch?.events[0]).toMatchObject({
			inputTokens: 100,
			cacheReadTokens: 600,
			cacheCreationTokens: 300,
		});
	});

	it("counts the completion with token counts once when Codex repeats it over HTTP", () => {
		// The same millisecond, the one without token counts first.
		const at = "2026-12-04T02:47:04.297Z";
		const [batch] = mapCodexLogs(
			logs(
				record("codex.sse_event", at, {
					"event.kind": "response.completed",
					duration_ms: "12",
				}),
				completed(at),
			),
			NOW,
		);
		expect(batch?.events).toHaveLength(1);
		expect(batch?.events[0]).toMatchObject({
			inputTokens: 25627 - 13696,
			outputTokens: 29,
		});
	});

	it("does not count a WebSocket warm-up, which has no output, as a model call", () => {
		const [batch] = mapCodexLogs(
			logs(
				completed("2026-12-04T02:47:04.297Z", {
					input_token_count: "2",
					cached_token_count: "0",
					output_token_count: "0",
				}),
			),
			NOW,
		);
		expect(batch).toMatchObject({
			startedAt: new Date("2026-12-04T02:47:04.297Z"),
			events: [],
		});
	});

	it("drops tool arguments and output, and keeps nothing but the allowlist", () => {
		const [batch] = mapCodexLogs(
			logs(
				record("codex.tool_result", "2026-12-04T02:47:04.545Z", {
					arguments: '{"cmd":"echo secret"}',
					output: "secret output",
					tool_name: "exec_command",
				}),
			),
			NOW,
		);
		expect(batch?.events).toEqual([]);
		expect(JSON.stringify(batch)).not.toMatch(/secret|someone@example/);
	});

	it("skips records without a conversation, a valid time, or valid counts", () => {
		const batches = mapCodexLogs(
			logs(
				record("codex.api_request", "2026-12-04T02:47:00Z", {
					"conversation.id": "",
				}),
				record("codex.user_prompt", "not a time"),
				completed("2026-12-04T02:47:04Z", { input_token_count: "-1" }),
				completed("2026-12-04T02:47:05Z", { output_token_count: "1.5" }),
				{
					timeUnixNano: nanos("2026-12-04T02:47:06Z"),
					eventName: null,
					body: "claude_code.api_request",
					attributes: attrs({ "session.id": "s1" }),
				},
			),
			NOW,
		);
		expect(batches).toEqual([]);
	});

	it("ignores Claude Code's records, and Claude Code's mapping ignores Codex's", () => {
		const codex = logs(completed("2026-12-04T02:47:04.297Z"));
		expect(mapClaudeCodeLogs(codex, NOW)).toEqual([]);
		expect(
			mapCodexLogs(
				[
					{
						resource: claude,
						records: [apiRequest("2026-12-04T02:00:00Z", "r1")],
					},
				],
				NOW,
			),
		).toEqual([]);
	});
});

describe("buildAgentSessionSummary", () => {
	const fact = (
		agentId: string | null,
		startedAt: string,
		agentTimeMs: number | null,
		input: number | null,
	): AgentSessionSummaryFact => ({
		agentId,
		product: "claude_code",
		userId: "u1",
		workspaceId: "w1",
		projectId: null,
		botName: null,
		startedAt: new Date(startedAt),
		agentTimeMs,
		usage:
			input === null
				? null
				: [
						{
							model: "m",
							inputTokens: input,
							outputTokens: 1,
							cacheReadTokens: 0,
							cacheCreationTokens: 0,
						},
					],
	});
	const facts = [
		fact("a1", "2026-06-01T10:00:00Z", 60_000, 10),
		fact("a2", "2026-06-01T11:00:00Z", null, 20),
		fact("a1", "2026-06-01T23:30:00Z", 30_000, null),
	];

	it("groups by day in the viewer's timezone, tokens only per agent", () => {
		const summary = buildAgentSessionSummary(
			facts,
			["date"],
			"Asia/Tokyo",
			new Map(),
		);
		// 23:30 UTC is the next day in Tokyo.
		expect(summary.groups.map((g) => [g.key.date, g.sessionCount])).toEqual([
			["2026-06-01", 2],
			["2026-06-02", 1],
		]);
		const [day] = summary.groups;
		expect(day).toMatchObject({
			agentTimeMs: 60_000,
			unknownAgentTimeCount: 1,
			unknownTokensCount: 0,
		});
		expect(day).not.toHaveProperty("tokens");
		expect(day?.byAgent.map((a) => [a.agentId, a.tokens?.inputTokens])).toEqual(
			[
				["a1", 10],
				["a2", 20],
			],
		);
	});

	it("keeps two users' bots of the same name apart", () => {
		const bot = (userId: string): AgentSessionSummaryFact => ({
			...fact("a1", "2026-06-01T10:00:00Z", 60_000, 10),
			userId,
			botName: "nightly",
		});
		const summary = buildAgentSessionSummary(
			[bot("u1"), bot("u2"), bot("u2")],
			["bot"],
			"UTC",
			new Map(),
		);
		expect(
			summary.groups.map((g) => [g.key.userId, g.key.botName, g.sessionCount]),
		).toEqual([
			["u1", "nightly", 1],
			["u2", "nightly", 2],
		]);
	});

	it("keeps unknown apart and makes one group without keys", () => {
		const summary = buildAgentSessionSummary(facts, [], "UTC", new Map());
		expect(summary.groups).toHaveLength(1);
		const a1 = summary.groups[0]?.byAgent.find((a) => a.agentId === "a1");
		expect(a1).toMatchObject({
			sessionCount: 2,
			agentTimeMs: 90_000,
			unknownTokensCount: 1,
			tokens: { inputTokens: 10 },
		});
		// Every quantity unknown: null, not 0.
		const none = buildAgentSessionSummary(
			[fact(null, "2026-06-01T10:00:00Z", null, null)],
			["agent"],
			"UTC",
			new Map(),
		);
		expect(none.groups[0]).toMatchObject({
			key: { agentId: null },
			agentTimeMs: null,
			byAgent: [{ agentId: null, tokens: null, unknownTokensCount: 1 }],
		});
	});
});
