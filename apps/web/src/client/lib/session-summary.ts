import {
	type AgentSessionSummary,
	type AgentSessionTokenTotals,
	type AiAgentSummary,
	headlineTokens,
} from "@spantail/core";

type Group = AgentSessionSummary["groups"][number];

const add = (
	into: AgentSessionTokenTotals | null,
	tokens: AgentSessionTokenTotals,
): AgentSessionTokenTotals => ({
	inputTokens: (into?.inputTokens ?? 0) + tokens.inputTokens,
	outputTokens: (into?.outputTokens ?? 0) + tokens.outputTokens,
	cacheReadTokens: (into?.cacheReadTokens ?? 0) + tokens.cacheReadTokens,
	cacheCreationTokens:
		(into?.cacheCreationTokens ?? 0) + tokens.cacheCreationTokens,
	totalTokens: (into?.totalTokens ?? 0) + tokens.totalTokens,
});

/** Each agent's known tokens per key, in key order; never across agents. */
function byKey<K>(
	groups: Group[],
	agentId: string,
	keyOf: (group: Group) => K,
): Array<{ key: K; tokens: AgentSessionTokenTotals }> {
	const out = new Map<string, { key: K; tokens: AgentSessionTokenTotals }>();
	for (const group of groups) {
		const row = group.byAgent.find((a) => a.agentId === agentId);
		if (!row?.tokens) continue;
		const key = keyOf(group);
		const id = JSON.stringify(key);
		out.set(id, { key, tokens: add(out.get(id)?.tokens ?? null, row.tokens) });
	}
	return [...out.values()];
}

/**
 * The per-agent token views the Home and project screens draw, from one
 * session summary grouped by `date` plus `project` (Home) or `bot` (the
 * project page, whose bot key also names each session's user). Tokens stay
 * per agent; a view whose key the summary was not grouped by is meaningless.
 */
export function tokenViews(summary: AgentSessionSummary) {
	const { groups } = summary;
	const agents = summary.agents.map((agent: AiAgentSummary) => {
		let tokens: AgentSessionTokenTotals | null = null;
		let unknown = 0;
		let userId: string | null = null;
		for (const group of groups) {
			const row = group.byAgent.find((a) => a.agentId === agent.id);
			if (!row) continue;
			userId ??= group.key.userId ?? null;
			unknown += row.unknownTokensCount;
			if (row.tokens) tokens = add(tokens, row.tokens);
		}
		return {
			agent,
			// An agent belongs to one user; known when grouped by bot.
			userId,
			tokens,
			// Partly unknown only when some usage is known; all unknown is null.
			partlyUnknown: tokens !== null && unknown > 0,
			byDate: byKey(groups, agent.id, (g) => g.key.date ?? "")
				.map(({ key, tokens }) => ({ date: key, tokens }))
				.sort((a, b) => a.date.localeCompare(b.date)),
			byProject: byKey(groups, agent.id, (g) => g.key.projectId ?? null).map(
				({ key, tokens }) => ({ projectId: key, tokens }),
			),
		};
	});
	const known = (row: (typeof agents)[number]) =>
		row.tokens ? headlineTokens(row.tokens) : -1;
	agents.sort((a, b) => known(b) - known(a));

	const bots = new Map<string, { userId: string; name: string }>();
	const byUserDate = new Map<
		string,
		{
			userId: string;
			date: string;
			sessions: number;
			unknownSessions: number;
			tokensByAgent: Array<{
				agentId: string | null;
				tokens: AgentSessionTokenTotals;
			}>;
		}
	>();
	for (const group of groups) {
		const { userId, date, botName } = group.key;
		if (userId && botName) {
			bots.set(JSON.stringify([userId, botName]), { userId, name: botName });
		}
		if (!userId || !date) continue;
		const id = JSON.stringify([userId, date]);
		const day = byUserDate.get(id) ?? {
			userId,
			date,
			sessions: 0,
			unknownSessions: 0,
			tokensByAgent: [],
		};
		byUserDate.set(id, day);
		day.sessions += group.sessionCount;
		day.unknownSessions += group.unknownTokensCount;
		for (const row of group.byAgent) {
			if (!row.tokens) continue;
			const entry = day.tokensByAgent.find((t) => t.agentId === row.agentId);
			if (entry) entry.tokens = add(entry.tokens, row.tokens);
			else day.tokensByAgent.push({ agentId: row.agentId, tokens: row.tokens });
		}
	}
	return {
		agents,
		bots: [...bots.values()],
		// Every day with a session, its usage known or not (ascending).
		dates: [
			...new Set(groups.flatMap((g) => (g.key.date ? [g.key.date] : []))),
		].sort(),
		// Each user's sessions per day (ascending by date).
		byUserDate: [...byUserDate.values()].sort((a, b) =>
			a.date.localeCompare(b.date),
		),
	};
}
export type TokenViews = ReturnType<typeof tokenViews>;

/**
 * The Agent activity page's rows, from the caller's own sessions summarized by
 * `workspace,project,bot,date`: one row per group and agent. A token count is
 * null when no session in the row reported it; `unknownTokens` says some
 * session did not, so its tokens are left out rather than added as 0.
 */
export function activityRows(summary: AgentSessionSummary) {
	return summary.groups.flatMap((group) =>
		group.byAgent.flatMap((row) =>
			row.agentId
				? [
						{
							// Null: Other, the activity that belongs to no workspace.
							workspaceId: group.key.workspaceId ?? null,
							projectId: group.key.projectId ?? null,
							agentId: row.agentId,
							botName: group.key.botName ?? null,
							date: group.key.date ?? "",
							inputTokens: row.tokens?.inputTokens ?? null,
							outputTokens: row.tokens?.outputTokens ?? null,
							unknownTokens: row.unknownTokensCount > 0,
						},
					]
				: [],
		),
	);
}
export type AgentActivityRow = ReturnType<typeof activityRows>[number];
