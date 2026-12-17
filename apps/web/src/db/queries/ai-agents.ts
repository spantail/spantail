import { and, asc, eq, inArray, sql } from "drizzle-orm";
import {
	type AgentProviderAccountFacts,
	type AiAgent,
	type AiAgentSummary,
	aiAgentAccount,
} from "#core";

import type { Database } from "../index";
import { agentSessions, aiAgents } from "../schema/agent-sessions";

type AiAgentRow = typeof aiAgents.$inferSelect;

// Correlated subqueries name the outer agent explicitly: Drizzle leaves the
// columns of a single-table select unqualified, and an unqualified name would
// bind to the subquery's own table.

/**
 * An agent's place among its user's seat agents of the same product, by
 * registration, when there are several (null otherwise): the built name
 * tells such seats apart without showing anything about their accounts.
 */
const seatOrdinal = sql<number | null>`(
	select case when "ai_agents"."account_key" like 'seat:%' and count(*) > 1
		then sum(b.created_at < "ai_agents"."created_at"
			or (b.created_at = "ai_agents"."created_at" and b.id <= "ai_agents"."id"))
		end
	from ${aiAgents} b
	where b.user_id = "ai_agents"."user_id" and b.product = "ai_agents"."product"
		and b.account_key like 'seat:%'
)`;

function toSummary(
	row: Pick<AiAgentRow, "id" | "product" | "accountKey" | "name">,
	ordinal: number | null,
): AiAgentSummary {
	return {
		id: row.id,
		product: row.product,
		kind: aiAgentAccount(row.accountKey).kind,
		name: row.name,
		ordinal: ordinal === null ? null : Number(ordinal),
	};
}

// Ids bound per statement, under D1's 100-parameter cap.
const AGENT_ID_CHUNK = 90;

/**
 * The agents with these ids as anyone who can see their activity sees them
 * (name and product, nothing about the account). The caller has already
 * checked the activity is visible.
 */
export async function listAiAgentSummaries(
	db: Database,
	ids: string[],
): Promise<Map<string, AiAgentSummary>> {
	const unique = [...new Set(ids)];
	const summaries = new Map<string, AiAgentSummary>();
	for (let i = 0; i < unique.length; i += AGENT_ID_CHUNK) {
		const rows = await db
			.select({
				id: aiAgents.id,
				product: aiAgents.product,
				accountKey: aiAgents.accountKey,
				name: aiAgents.name,
				ordinal: seatOrdinal,
			})
			.from(aiAgents)
			.where(inArray(aiAgents.id, unique.slice(i, i + AGENT_ID_CHUNK)));
		for (const row of rows) summaries.set(row.id, toSummary(row, row.ordinal));
	}
	return summaries;
}

/**
 * The user's own agents that have run at least one session, with the
 * account's details only they see. The plan and organization are those the
 * agent's latest session reported, since the plan is kept per session.
 */
export function listOwnAiAgents(
	db: Database,
	userId: string,
): Promise<AiAgent[]> {
	return selectOwnAiAgents(db, userId);
}

/** One of the user's agents, with or without sessions; undefined if not theirs. */
export async function getOwnAiAgent(
	db: Database,
	userId: string,
	id: string,
): Promise<AiAgent | undefined> {
	const [agent] = await selectOwnAiAgents(db, userId, id);
	return agent;
}

// The user's agents that have sessions, or the one agent `id` either way.
async function selectOwnAiAgents(
	db: Database,
	userId: string,
	id?: string,
): Promise<AiAgent[]> {
	const latestFacts = sql<string | null>`(
		select s.provider_account from ${agentSessions} s
		where s.agent_id = "ai_agents"."id" and s.provider_account is not null
		order by s.started_at desc limit 1
	)`;
	const rows = await db
		.select({
			id: aiAgents.id,
			product: aiAgents.product,
			accountKey: aiAgents.accountKey,
			name: aiAgents.name,
			createdAt: aiAgents.createdAt,
			ordinal: seatOrdinal,
			facts: latestFacts,
		})
		.from(aiAgents)
		.where(
			and(
				eq(aiAgents.userId, userId),
				id
					? eq(aiAgents.id, id)
					: sql`exists (select 1 from ${agentSessions} s where s.agent_id = "ai_agents"."id" and s.top_level_session_id is null)`,
			),
		)
		.orderBy(asc(aiAgents.product), asc(aiAgents.createdAt), asc(aiAgents.id));
	return rows.map((row) => {
		const facts = row.facts
			? (JSON.parse(row.facts) as AgentProviderAccountFacts)
			: null;
		return {
			...toSummary(row, row.ordinal),
			accountId: aiAgentAccount(row.accountKey).accountId,
			plan: facts?.plan ?? null,
			organizationId: facts?.organizationId ?? null,
			createdAt: row.createdAt.toISOString(),
		};
	});
}

/**
 * Renames one of the user's own agents (null removes the name it was given).
 * Returns false when the user has no such agent.
 */
export async function renameOwnAiAgent(
	db: Database,
	userId: string,
	id: string,
	name: string | null,
): Promise<boolean> {
	const rows = await db
		.update(aiAgents)
		.set({ name })
		.where(and(eq(aiAgents.id, id), eq(aiAgents.userId, userId)))
		.returning({ id: aiAgents.id });
	return rows.length > 0;
}
