import type { AgentSessionBatch } from "@spantail/core";
import { getTableColumns, sql } from "drizzle-orm";

import type { Database } from "../index";
import {
	agentSessionEvents,
	agentSessions,
	agentSessionTimeSamples,
} from "../schema/agent-sessions";

// D1 caps bound parameters per statement at 100. Bounding by every column of
// the table keeps a chunk within the cap whichever fields a row supplies.
const D1_MAX_PARAMS = 100;
const EVENT_INSERT_CHUNK = Math.floor(
	D1_MAX_PARAMS / Object.keys(getTableColumns(agentSessionEvents)).length,
);
const SAMPLE_INSERT_CHUNK = Math.floor(
	D1_MAX_PARAMS / Object.keys(getTableColumns(agentSessionTimeSamples)).length,
);

export type AgentSessionRow = typeof agentSessions.$inferSelect;

/**
 * Records what one export request says about one session of a user, arriving
 * through a user ingest token, and returns the session's id. Idempotent, so a
 * re-sent batch changes nothing:
 *
 * - the session is upserted on (user, agent, session id); its start only
 *   moves earlier and its end only later, and the token it first arrived
 *   through is kept;
 * - events are keyed by request id and agent-time samples by their interval,
 *   and repeats are ignored;
 * - tokens and agent time are then recomputed from the stored rows in one
 *   statement, so concurrent requests converge on the same totals.
 *
 * The session stays unclassified (no workspace) until destination resolution
 * lands.
 */
export async function ingestAgentSessionBatch(
	db: Database,
	input: { userId: string; ingestTokenId: string; batch: AgentSessionBatch },
): Promise<string> {
	const { userId, ingestTokenId, batch } = input;
	const [session] = await db
		.insert(agentSessions)
		.values({
			id: crypto.randomUUID(),
			userId,
			ingestTokenId,
			agent: batch.agent,
			externalSessionId: batch.externalSessionId,
			repositoryUrl: batch.repositoryUrl,
			providerAccount: batch.providerAccount,
			startedAt: batch.startedAt,
			endedAt: batch.endedAt,
		})
		.onConflictDoUpdate({
			target: [
				agentSessions.userId,
				agentSessions.agent,
				agentSessions.externalSessionId,
			],
			set: {
				startedAt: sql`min(${agentSessions.startedAt}, excluded.started_at)`,
				endedAt: sql`max(coalesce(${agentSessions.endedAt}, excluded.ended_at), coalesce(excluded.ended_at, ${agentSessions.endedAt}))`,
				repositoryUrl: sql`coalesce(excluded.repository_url, ${agentSessions.repositoryUrl})`,
				providerAccount: sql`coalesce(excluded.provider_account, ${agentSessions.providerAccount})`,
				updatedAt: new Date(),
			},
		})
		.returning({
			id: agentSessions.id,
			workspaceId: agentSessions.workspaceId,
		});
	if (!session) throw new Error("agent session upsert returned no row");

	for (let i = 0; i < batch.events.length; i += EVENT_INSERT_CHUNK) {
		await db
			.insert(agentSessionEvents)
			.values(
				batch.events.slice(i, i + EVENT_INSERT_CHUNK).map((e) => ({
					id: crypto.randomUUID(),
					agentSessionId: session.id,
					workspaceId: session.workspaceId,
					ingestTokenId,
					...e,
				})),
			)
			.onConflictDoNothing({
				target: [
					agentSessionEvents.agentSessionId,
					agentSessionEvents.requestId,
				],
			});
	}
	for (let i = 0; i < batch.agentTime.length; i += SAMPLE_INSERT_CHUNK) {
		await db
			.insert(agentSessionTimeSamples)
			.values(
				batch.agentTime
					.slice(i, i + SAMPLE_INSERT_CHUNK)
					.map((s) => ({ agentSessionId: session.id, ...s })),
			)
			.onConflictDoNothing();
	}

	if (batch.events.length > 0 || batch.agentTime.length > 0) {
		await db.run(sql`
			update ${agentSessions} set
				usage = (
					select json_group_array(json_object(
						'model', model,
						'inputTokens', input_tokens,
						'outputTokens', output_tokens,
						'cacheReadTokens', cache_read_tokens,
						'cacheCreationTokens', cache_creation_tokens
					))
					from (
						select model,
							sum(input_tokens) as input_tokens,
							sum(output_tokens) as output_tokens,
							sum(cache_read_tokens) as cache_read_tokens,
							sum(cache_creation_tokens) as cache_creation_tokens
						from ${agentSessionEvents}
						where agent_session_id = ${session.id}
						group by model
						order by model
					)
					having count(*) > 0
				),
				agent_time_ms = (
					select sum(duration_ms) from ${agentSessionTimeSamples}
					where agent_session_id = ${session.id}
				)
			where id = ${session.id}
		`);
	}
	return session.id;
}
