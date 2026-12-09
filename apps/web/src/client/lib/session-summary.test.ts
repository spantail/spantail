import type { AgentSessionSummary } from "@spantail/core";
import { expect, it } from "vitest";

import { activityRows, tokenViews } from "./session-summary";

const totals = (input: number, output: number) => ({
	inputTokens: input,
	outputTokens: output,
	cacheReadTokens: 0,
	cacheCreationTokens: 0,
	totalTokens: input + output,
});

const figures = (sessionCount: number, unknownTokensCount = 0) => ({
	sessionCount,
	agentTimeMs: null,
	unknownAgentTimeCount: sessionCount,
	unknownTokensCount,
});

const agent = (id: string) => ({
	id,
	product: "claude_code" as const,
	kind: "seat" as const,
	name: null,
	ordinal: null,
});

// Grouped by date and bot: the bot key names each session's user.
const summary: AgentSessionSummary = {
	agents: [agent("a1"), agent("a2")],
	groups: [
		{
			key: { date: "2026-12-01", botName: null, userId: "u1" },
			...figures(3, 1),
			byAgent: [
				{ agentId: "a1", ...figures(2), tokens: totals(10, 5) },
				{ agentId: "a2", ...figures(1, 1), tokens: null },
			],
		},
		{
			key: { date: "2026-12-02", botName: "nightly", userId: "u1" },
			...figures(1),
			byAgent: [{ agentId: "a1", ...figures(1), tokens: totals(1, 1) }],
		},
	],
};

it("keeps tokens per agent, and an unknown agent's as null", () => {
	const views = tokenViews(summary);
	expect(
		views.agents.map((row) => [
			row.agent.id,
			row.userId,
			row.tokens,
			row.partlyUnknown,
		]),
	).toEqual([
		["a1", "u1", totals(11, 6), false],
		["a2", "u1", null, false],
	]);
	expect(views.agents[0]?.byDate).toEqual([
		{ date: "2026-12-01", tokens: totals(10, 5) },
		{ date: "2026-12-02", tokens: totals(1, 1) },
	]);
	expect(views.bots).toEqual([{ userId: "u1", name: "nightly" }]);
	expect(views.dates).toEqual(["2026-12-01", "2026-12-02"]);
	// A user's day merges bot groups, counts unknown sessions, and keeps the
	// known tokens per agent.
	expect(views.byUserDate[0]).toEqual({
		userId: "u1",
		date: "2026-12-01",
		sessions: 3,
		unknownSessions: 1,
		tokensByAgent: [{ agentId: "a1", tokens: totals(10, 5) }],
	});
});

it("folds a group and agent into an Agent activity row", () => {
	const rows = activityRows({
		agents: [agent("a1")],
		groups: [
			{
				key: {
					workspaceId: null,
					projectId: null,
					botName: null,
					userId: "u1",
					date: "2026-12-01",
				},
				...figures(2, 1),
				byAgent: [{ agentId: "a1", ...figures(2, 1), tokens: totals(3, 4) }],
			},
		],
	});
	expect(rows).toEqual([
		{
			workspaceId: null,
			projectId: null,
			agentId: "a1",
			botName: null,
			date: "2026-12-01",
			inputTokens: 3,
			outputTokens: 4,
			unknownTokens: true,
		},
	]);
});
