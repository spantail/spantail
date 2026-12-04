import {
	type AgentSessionBatch,
	type AgentSessionDestinationSource,
	repoFullNameFromUrl,
} from "@spantail/core";
import {
	type AnyColumn,
	and,
	eq,
	getTableColumns,
	isNull,
	sql,
} from "drizzle-orm";

import type { Database } from "../index";
import {
	agentSessionEvents,
	agentSessions,
	agentSessionTimeSamples,
} from "../schema/agent-sessions";
import { projects, workspaceMembers, workspaces } from "../schema/domain";
import { githubRepoMappings } from "../schema/github";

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

/** A destination a client reports explicitly (a link file, a launch-time setting). */
export interface ExplicitAgentSessionDestination {
	workspaceId: string;
	projectId?: string | null;
}

interface AgentSessionDestination {
	workspaceId: string | null;
	projectId: string | null;
	destinationSource: AgentSessionDestinationSource | null;
}

/**
 * Whether `userId` may have a session placed in `workspaceId`: a live member
 * of a workspace that is not archived (an archived workspace rejects every
 * write, so the session stays unclassified rather than being rejected).
 */
async function canPlaceInWorkspace(
	db: Database,
	userId: string,
	workspaceId: string,
): Promise<boolean> {
	const row = await db
		.select({ workspaceId: workspaceMembers.workspaceId })
		.from(workspaceMembers)
		.innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
		.where(
			and(
				eq(workspaceMembers.workspaceId, workspaceId),
				eq(workspaceMembers.userId, userId),
				isNull(workspaces.archivedAt),
			),
		)
		.get();
	return row !== undefined;
}

/**
 * Decides where a user's session goes (docs/data-model.md, Destination): an
 * explicit destination wins; otherwise the repository mapping decides; either
 * is bounded by the user's live membership (workspace membership only — not
 * project access). Returns null when neither applies, i.e. there is nothing to
 * decide from; a destination with a null workspace means the session is
 * unclassified although it was decided (an explicit destination the user may
 * not use, which the mapping does not override).
 */
async function resolveAgentSessionDestination(
	db: Database,
	input: {
		userId: string;
		repositoryUrl: string | null;
		explicit?: ExplicitAgentSessionDestination;
	},
): Promise<AgentSessionDestination | null> {
	const { userId, repositoryUrl, explicit } = input;
	if (explicit) {
		const unclassified = {
			workspaceId: null,
			projectId: null,
			destinationSource: "explicit",
		} as const;
		if (!(await canPlaceInWorkspace(db, userId, explicit.workspaceId))) {
			return unclassified;
		}
		const projectId = explicit.projectId ?? null;
		if (projectId) {
			const project = await db
				.select({ id: projects.id })
				.from(projects)
				.where(
					and(
						eq(projects.id, projectId),
						eq(projects.workspaceId, explicit.workspaceId),
					),
				)
				.get();
			if (!project) return unclassified;
		}
		return {
			workspaceId: explicit.workspaceId,
			projectId,
			destinationSource: "explicit",
		};
	}
	const fullName = repositoryUrl ? repoFullNameFromUrl(repositoryUrl) : null;
	if (!fullName) return null;
	const mapping = await db
		.select({
			workspaceId: githubRepoMappings.workspaceId,
			projectId: githubRepoMappings.projectId,
		})
		.from(githubRepoMappings)
		.where(eq(githubRepoMappings.repoFullName, fullName))
		.get();
	if (!mapping) return null;
	if (!(await canPlaceInWorkspace(db, userId, mapping.workspaceId))) {
		return null;
	}
	return { ...mapping, destinationSource: "mapping" };
}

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
 * The destination is resolved (see {@link resolveAgentSessionDestination})
 * when the session is created and again when its repository URL first
 * arrives, or whenever the request carries an explicit destination. A session
 * its user assigned is never moved, and a re-sent or backfilled batch does
 * not re-resolve a session, so a mapping change applies to future sessions
 * only. Nothing is recorded for a session whose workspace is archived.
 */
export async function ingestAgentSessionBatch(
	db: Database,
	input: {
		userId: string;
		ingestTokenId: string;
		batch: AgentSessionBatch;
		explicit?: ExplicitAgentSessionDestination;
	},
): Promise<string> {
	const { userId, ingestTokenId, batch, explicit } = input;
	const existing = await db
		.select({
			id: agentSessions.id,
			repositoryUrl: agentSessions.repositoryUrl,
			workspaceArchivedAt: workspaces.archivedAt,
		})
		.from(agentSessions)
		.leftJoin(workspaces, eq(workspaces.id, agentSessions.workspaceId))
		.where(
			and(
				eq(agentSessions.userId, userId),
				eq(agentSessions.agent, batch.agent),
				eq(agentSessions.externalSessionId, batch.externalSessionId),
			),
		)
		.get();
	// An archived workspace is read-only: a session in one stays as it was,
	// and what arrives for it is dropped — not rejected, so the exporter does
	// not retry it.
	if (existing?.workspaceArchivedAt) return existing.id;
	// Resolve before writing, then record the destination in the same
	// statement that records the repository URL: a failed attempt leaves
	// nothing behind, so its retry resolves again.
	const destination =
		explicit || (batch.repositoryUrl !== null && !existing?.repositoryUrl)
			? await resolveAgentSessionDestination(db, {
					userId,
					repositoryUrl: batch.repositoryUrl,
					explicit,
				})
			: null;
	// The guard is re-checked against the stored row: an explicit destination
	// replaces anything but a user's assignment; a mapping only places a
	// session nothing has decided yet whose repository URL is new.
	const movable =
		destination?.destinationSource === "explicit"
			? sql`coalesce(${agentSessions.destinationSource}, '') <> 'assigned'`
			: sql`${agentSessions.destinationSource} is null and ${agentSessions.repositoryUrl} is null`;
	const ifMovable = <T>(value: T, column: AnyColumn) =>
		sql`case when ${movable} then ${value} else ${column} end`;
	const upsert = db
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
			...destination,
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
				...(destination && {
					workspaceId: ifMovable(
						destination.workspaceId,
						agentSessions.workspaceId,
					),
					projectId: ifMovable(destination.projectId, agentSessions.projectId),
					destinationSource: ifMovable(
						destination.destinationSource,
						agentSessions.destinationSource,
					),
				}),
				updatedAt: new Date(),
			},
		})
		.returning({ id: agentSessions.id });
	// When the destination may change, the existing events follow it in the
	// same transaction, so the session and its events never disagree.
	const sessionId = sql`(select ${agentSessions.id} from ${agentSessions} where ${agentSessions.userId} = ${userId} and ${agentSessions.agent} = ${batch.agent} and ${agentSessions.externalSessionId} = ${batch.externalSessionId})`;
	const [[session]] = destination
		? await db.batch([
				upsert,
				db
					.update(agentSessionEvents)
					.set({
						workspaceId: sql`(select ${agentSessions.workspaceId} from ${agentSessions} where ${agentSessions.id} = ${agentSessionEvents.agentSessionId})`,
					})
					.where(eq(agentSessionEvents.agentSessionId, sessionId)),
			])
		: [await upsert];
	if (!session) throw new Error("agent session upsert returned no row");
	// New events carry the session's workspace, read from the stored row in
	// each statement rather than from a snapshot, so they converge however
	// concurrent requests interleave.
	const sessionWorkspace = sql`(select ${agentSessions.workspaceId} from ${agentSessions} where ${agentSessions.id} = ${session.id})`;

	for (let i = 0; i < batch.events.length; i += EVENT_INSERT_CHUNK) {
		await db
			.insert(agentSessionEvents)
			.values(
				batch.events.slice(i, i + EVENT_INSERT_CHUNK).map((e) => ({
					id: crypto.randomUUID(),
					agentSessionId: session.id,
					workspaceId: sessionWorkspace,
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
