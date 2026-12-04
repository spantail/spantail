import { describe, expect, it } from "vitest";

import {
	AgentExportTooLargeError,
	agentSessionBranchesSchema,
	agentSessionTokenTotals,
	listAgentSessionsQuerySchema,
	MAX_RECORDS_PER_EXPORT,
	mapClaudeCodeLogs,
	mapClaudeCodeMetrics,
} from "./agent-session";
import type {
	OtlpAttributeValue,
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
			agent: "claude_code",
			externalSessionId: "s1",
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
		expect(two.map((b) => b.externalSessionId)).toEqual(["s1", "s2"]);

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
			externalSessionId: "s1",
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
	it("takes exactly one of a workspace or the unclassified scope", () => {
		expect(
			listAgentSessionsQuerySchema.parse({ unclassified: "true" }),
		).toMatchObject({ unclassified: true, limit: 50, offset: 0 });
		expect(
			listAgentSessionsQuerySchema.parse({ workspaceId: "ws" }),
		).toMatchObject({ workspaceId: "ws" });
		for (const query of [
			{},
			{ unclassified: "false" },
			{ workspaceId: "ws", unclassified: "true" },
			{ unclassified: "true", projectId: "p" },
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
