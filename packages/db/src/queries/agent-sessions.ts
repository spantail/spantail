import {
	type AgentActivityRow,
	type AgentProviderAccountFacts,
	type AgentSessionBatch,
	type AgentSessionDestinationSource,
	type AgentSessionProduct,
	type AgentSessionSummary,
	type AgentTokenStatsSession,
	aiAgentAccount,
	aiAgentAccountKey,
	CODEX_OTEL_REQUEST_ID_PREFIX,
	repoFullNameFromUrl,
	shiftDays,
	todayInTimezone,
	zonedDateTimeToUtc,
} from "@spantail/core";
import {
	type AnyColumn,
	and,
	asc,
	desc,
	eq,
	getTableColumns,
	gte,
	inArray,
	isNotNull,
	isNull,
	lt,
	or,
	type SQL,
	sql,
} from "drizzle-orm";

import type { Database } from "../index";
import {
	agentSessionEvents,
	agentSessions,
	agentSessionTimeSamples,
	aiAgents,
	workEntryAgentEntries,
} from "../schema/agent-sessions";
import { agentEntries, agentEvents } from "../schema/agents";
import {
	projects,
	workEntries,
	workspaceMembers,
	workspaces,
} from "../schema/domain";
import { githubRepoMappings } from "../schema/github";
import { type EntryAccessScope, entryAccessCondition } from "./entry-access";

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

/** Session facts reported by hooks or the re-read (beyond the batch). */
export interface AgentSessionFactsInput {
	title: string | null;
	claimedBotName: string | null;
	branch: string | null;
	refs: string[] | null;
}

// The most branches or references a session keeps (agentSessionBranchesSchema,
// agentSessionRefsSchema).
const MAX_SESSION_REFERENCES = 20;

/**
 * A JSON-array column merged with an incoming JSON array: the stored items,
 * then incoming items not yet stored, in order of first appearance, capped at
 * MAX_SESSION_REFERENCES. Null incoming leaves the column unchanged.
 */
function appendDistinct(column: AnyColumn, incoming: SQL) {
	return sql`case
		when ${incoming} is null then ${column}
		else (
			select json_group_array(value) from (
				select value from (
					select value, 0 as src, cast(key as integer) as pos
						from json_each(coalesce(${column}, '[]'))
					union all
					select value, 1 as src, cast(key as integer) as pos
						from json_each(${incoming})
						where value not in (
							select value from json_each(coalesce(${column}, '[]'))
						)
				)
				order by src, pos
				limit ${MAX_SESSION_REFERENCES}
			)
		)
	end`;
}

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
 * How much an account key says about the account, so a session moves to a
 * better-known agent but never back: an unknown agent knows nothing, an
 * API-key agent knows the session was not a seat, a seat agent is exact.
 */
const ACCOUNT_KIND_RANK = { unknown: 0, api_key: 1, seat: 2 } as const;
const accountKindRank = (accountKey: SQL) =>
	sql`(case when ${accountKey} like 'seat:%' then ${ACCOUNT_KIND_RANK.seat} when ${accountKey} = 'api_key' then ${ACCOUNT_KIND_RANK.api_key} else ${ACCOUNT_KIND_RANK.unknown} end)`;

/**
 * The id of the user's agent for a product and the account facts a session
 * reports, registering the agent on first sight (docs/data-model.md, Agent).
 */
async function registerAiAgent(
	db: Database,
	userId: string,
	product: AgentSessionProduct,
	facts: AgentProviderAccountFacts | null,
): Promise<{ id: string; accountKey: string }> {
	const accountKey = aiAgentAccountKey(product, facts);
	// A no-op update rather than DO NOTHING, so the existing row is returned.
	const [agent] = await db
		.insert(aiAgents)
		.values({ id: crypto.randomUUID(), userId, product, accountKey })
		.onConflictDoUpdate({
			target: [aiAgents.userId, aiAgents.product, aiAgents.accountKey],
			set: { accountKey: sql`excluded.account_key` },
		})
		.returning({ id: aiAgents.id });
	if (!agent) throw new Error("agent upsert returned no row");
	return { id: agent.id, accountKey };
}

/**
 * Records what one export request says about one session of a user, arriving
 * through a user ingest token, and returns the session's id. Idempotent, so a
 * re-sent batch changes nothing:
 *
 * - the session is upserted on (user, product, session id); its start only
 *   moves earlier and its end only later, and the token it first arrived
 *   through is kept;
 * - the agent the reported account facts name is registered, and the session
 *   runs as it unless it already runs as a better-known one (a seat over
 *   API-key use over the unknown agent), so a session that reached
 *   the unknown agent before its account was known moves once it is; the facts
 *   themselves merge per field;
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
 *
 * Session facts from hooks and the re-read (`facts`) merge per field, so a
 * repeated call changes nothing and a stale out-of-order one is corrected by
 * the next call: the title and the claimed bot name take the last value
 * received; a branch and references are added to the session's distinct lists
 * (in order of first appearance, up to MAX_SESSION_REFERENCES each).
 */
export async function ingestAgentSessionBatch(
	db: Database,
	input: {
		userId: string;
		ingestTokenId: string;
		batch: AgentSessionBatch;
		explicit?: ExplicitAgentSessionDestination;
		facts?: AgentSessionFactsInput;
	},
): Promise<string> {
	const { userId, ingestTokenId, batch, explicit, facts } = input;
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
				eq(agentSessions.product, batch.product),
				eq(agentSessions.externalSessionId, batch.externalSessionId),
			),
		)
		.get();
	// An archived workspace is read-only: a session in one stays as it was,
	// and what arrives for it is dropped — not rejected, so the exporter does
	// not retry it.
	if (existing?.workspaceArchivedAt) return existing.id;
	const agent = await registerAiAgent(
		db,
		userId,
		batch.product,
		batch.providerAccount,
	);
	const agentRank = ACCOUNT_KIND_RANK[aiAgentAccount(agent.accountKey).kind];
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
			product: batch.product,
			agentId: agent.id,
			externalSessionId: batch.externalSessionId,
			repositoryUrl: batch.repositoryUrl,
			providerAccount: batch.providerAccount,
			claimedBotName: facts?.claimedBotName ?? null,
			title: facts?.title ?? null,
			branches: facts?.branch ? [facts.branch] : null,
			refs: facts?.refs ?? null,
			startedAt: batch.startedAt,
			endedAt: batch.endedAt,
			...destination,
		})
		.onConflictDoUpdate({
			target: [
				agentSessions.userId,
				agentSessions.product,
				agentSessions.externalSessionId,
			],
			set: {
				agentId: sql`case when "agent_sessions"."agent_id" is null or ${agentRank} > (select ${accountKindRank(sql`a.account_key`)} from ${aiAgents} a where a.id = "agent_sessions"."agent_id") then excluded.agent_id else "agent_sessions"."agent_id" end`,
				startedAt: sql`min(${agentSessions.startedAt}, excluded.started_at)`,
				endedAt: sql`max(coalesce(${agentSessions.endedAt}, excluded.ended_at), coalesce(excluded.ended_at, ${agentSessions.endedAt}))`,
				repositoryUrl: sql`coalesce(excluded.repository_url, ${agentSessions.repositoryUrl})`,
				// Per field, the latest value wins: OTel and the re-read each report
				// part of the facts (Codex's plan comes only from the re-read).
				providerAccount: sql`case when excluded.provider_account is null then ${agentSessions.providerAccount} else json_patch(coalesce(${agentSessions.providerAccount}, '{}'), excluded.provider_account) end`,
				claimedBotName: sql`coalesce(excluded.claimed_bot_name, ${agentSessions.claimedBotName})`,
				title: sql`coalesce(excluded.title, ${agentSessions.title})`,
				branches: appendDistinct(
					agentSessions.branches,
					sql`excluded.branches`,
				),
				refs: appendDistinct(agentSessions.refs, sql`excluded.refs`),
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
	const sessionId = sql`(select ${agentSessions.id} from ${agentSessions} where ${agentSessions.userId} = ${userId} and ${agentSessions.product} = ${batch.product} and ${agentSessions.externalSessionId} = ${batch.externalSessionId})`;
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

	if (batch.product === "codex" && batch.events.length > 0) {
		await db.run(supersedeCodexOtelEvents(session.id));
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

/**
 * Codex's export has no per-call id, so its OTel-derived model calls
 * (request id `otel:<time>`) are provisional and the re-read of its session
 * files — keyed by the response id — is authoritative (docs/data-model.md,
 * OTel GenAI mapping). This deletes the session's OTel-derived calls a re-read
 * covers: those at or before its latest re-read call. It runs after every
 * Codex write from either path, so the result is the same in any order: a
 * re-read replaces what OTel reported up to it, and an OTel call arriving
 * after the re-read that already covers it is dropped; calls after the
 * re-read's coverage stay until the next re-read.
 */
function supersedeCodexOtelEvents(sessionId: string): SQL {
	const otelPattern = `${CODEX_OTEL_REQUEST_ID_PREFIX}%`;
	return sql`
		delete from ${agentSessionEvents}
		where ${agentSessionEvents.agentSessionId} = ${sessionId}
			and ${agentSessionEvents.requestId} like ${otelPattern}
			and ${agentSessionEvents.timestamp} <= (
				select max(${agentSessionEvents.timestamp}) from ${agentSessionEvents}
				where ${agentSessionEvents.agentSessionId} = ${sessionId}
					and ${agentSessionEvents.requestId} not like ${otelPattern}
			)
	`;
}

/**
 * Which agent sessions a read addresses: one workspace's, filtered by the
 * caller's access in it, or the caller's own unclassified ones (visible to
 * nobody else, admins included). See docs/permissions.md.
 */
export type AgentSessionReadScope =
	| { kind: "workspace"; workspaceId: string; access: EntryAccessScope }
	| { kind: "unclassified"; userId: string }
	| { kind: "ingestToken"; userId: string; ingestTokenId: string }
	// The user's own sessions on the Agent activity page: in Other or in a
	// workspace they are a member of — in one of them (`workspaceId`), in
	// Other (null), or anywhere (undefined).
	| { kind: "own"; userId: string; workspaceId?: string | null };

export interface AgentSessionFilter {
	scope: AgentSessionReadScope;
	/** A project, or null for sessions without one. */
	projectId?: string | null;
	product?: AgentSessionProduct;
	agentId?: string;
	userId?: string;
	/** The bot that ran the session, by its claimed name. */
	botName?: string;
	/** Inclusive local dates in `timezone`, matched against `startedAt`. */
	from?: string;
	to?: string;
	timezone: string;
}

/** The workspaces a user is a member of, as a subquery. */
const memberWorkspaceIds = (userId: string) =>
	sql`(select ${workspaceMembers.workspaceId} from ${workspaceMembers} where ${workspaceMembers.userId} = ${userId})`;

/** The sessions a read scope may see (see AgentSessionReadScope). */
export function scopeCondition(scope: AgentSessionReadScope): SQL | undefined {
	// What one of the user's machines sent: only the user's own sessions, in
	// any workspace or unclassified.
	if (scope.kind === "ingestToken") {
		return and(
			eq(agentSessions.ingestTokenId, scope.ingestTokenId),
			eq(agentSessions.userId, scope.userId),
		);
	}
	if (scope.kind === "own") {
		const own = eq(agentSessions.userId, scope.userId);
		if (scope.workspaceId === null) {
			return and(own, isNull(agentSessions.workspaceId));
		}
		const member = inArray(
			agentSessions.workspaceId,
			memberWorkspaceIds(scope.userId),
		);
		if (scope.workspaceId) {
			return and(own, eq(agentSessions.workspaceId, scope.workspaceId), member);
		}
		return and(own, or(isNull(agentSessions.workspaceId), member));
	}
	if (scope.kind === "unclassified") {
		return and(
			isNull(agentSessions.workspaceId),
			eq(agentSessions.userId, scope.userId),
		);
	}
	// The access predicate's `self` branch has no workspace of its own, so the
	// workspace is always pinned too. Like V1 agent activity, a session without
	// a project is private to its user (and the workspace's admins).
	return and(
		eq(agentSessions.workspaceId, scope.workspaceId),
		entryAccessCondition(
			{
				workspaceId: agentSessions.workspaceId,
				projectId: agentSessions.projectId,
				self: agentSessions.userId,
			},
			scope.access,
			{ unassignedWorkspaceWide: false },
		),
	);
}

function agentSessionConditions(filter: AgentSessionFilter): SQL[] {
	const conditions: SQL[] = [];
	const scope = scopeCondition(filter.scope);
	if (scope) conditions.push(scope);
	if (filter.projectId === null) {
		conditions.push(isNull(agentSessions.projectId));
	} else if (filter.projectId) {
		conditions.push(eq(agentSessions.projectId, filter.projectId));
	}
	if (filter.product) {
		conditions.push(eq(agentSessions.product, filter.product));
	}
	if (filter.agentId)
		conditions.push(eq(agentSessions.agentId, filter.agentId));
	if (filter.userId) conditions.push(eq(agentSessions.userId, filter.userId));
	if (filter.botName)
		conditions.push(eq(agentSessions.claimedBotName, filter.botName));
	// A half-open [from 00:00, to+1 00:00) instant range in the viewer's
	// timezone: a session's calendar day is derived from its start at read time.
	if (filter.from) {
		conditions.push(
			gte(
				agentSessions.startedAt,
				new Date(zonedDateTimeToUtc(filter.from, "00:00", filter.timezone)),
			),
		);
	}
	if (filter.to) {
		conditions.push(
			lt(
				agentSessions.startedAt,
				new Date(
					zonedDateTimeToUtc(shiftDays(filter.to, 1), "00:00", filter.timezone),
				),
			),
		);
	}
	return conditions;
}

/** Most recently active first; `id` breaks ties so paging is stable. */
const lastActivityAt = sql`coalesce(${agentSessions.endedAt}, ${agentSessions.startedAt})`;

export async function listAgentSessions(
	db: Database,
	filter: AgentSessionFilter & {
		limit: number;
		offset: number;
		sort?: "activity" | "started";
	},
): Promise<AgentSessionRow[]> {
	return db
		.select()
		.from(agentSessions)
		.where(and(...agentSessionConditions(filter)))
		.orderBy(
			desc(
				filter.sort === "started" ? agentSessions.startedAt : lastActivityAt,
			),
			desc(agentSessions.id),
		)
		.limit(filter.limit)
		.offset(filter.offset);
}

/**
 * The sessions a report covers: in its workspaces (never Other), started in
 * the period in `timezone`, narrowed to projects and users, and filtered by
 * the runner's access across those workspaces (`access`, as for entries).
 */
export async function listAgentSessionsForReport(
	db: Database,
	query: {
		workspaceIds: string[];
		projectIds?: string[];
		userIds?: string[];
		from: string;
		to: string;
		timezone: string;
		access: EntryAccessScope;
	},
): Promise<AgentSessionRow[]> {
	if (query.workspaceIds.length === 0) return [];
	const conditions: SQL[] = [
		inArray(agentSessions.workspaceId, query.workspaceIds),
		gte(
			agentSessions.startedAt,
			new Date(zonedDateTimeToUtc(query.from, "00:00", query.timezone)),
		),
		lt(
			agentSessions.startedAt,
			new Date(
				zonedDateTimeToUtc(shiftDays(query.to, 1), "00:00", query.timezone),
			),
		),
	];
	if (query.projectIds?.length)
		conditions.push(inArray(agentSessions.projectId, query.projectIds));
	if (query.userIds?.length)
		conditions.push(inArray(agentSessions.userId, query.userIds));
	// Like a workspace's sessions, one without a project is private to its
	// user (and the workspace's admins).
	const access = entryAccessCondition(
		{
			workspaceId: agentSessions.workspaceId,
			projectId: agentSessions.projectId,
			self: agentSessions.userId,
		},
		query.access,
		{ unassignedWorkspaceWide: false },
	);
	if (access) conditions.push(access);
	return db
		.select()
		.from(agentSessions)
		.where(and(...conditions))
		.orderBy(asc(agentSessions.startedAt), asc(agentSessions.id));
}

/**
 * Totals over every session matching the filter. Unknown is never added as 0:
 * a total sums only the sessions whose quantity is known, and is null when
 * none is.
 */
export async function getAgentSessionSummary(
	db: Database,
	filter: AgentSessionFilter,
): Promise<AgentSessionSummary> {
	const where = and(...agentSessionConditions(filter));
	const [counts] = await db
		.select({
			sessionCount: sql<number>`count(*)`,
			unknownTokensCount: sql<number>`coalesce(sum(${agentSessions.usage} is null), 0)`,
			unknownAgentTimeCount: sql<number>`coalesce(sum(${agentSessions.agentTimeMs} is null), 0)`,
			agentTimeMs: sql<number | null>`sum(${agentSessions.agentTimeMs})`,
		})
		.from(agentSessions)
		.where(where);
	const sessionCount = Number(counts?.sessionCount ?? 0);
	const unknownTokensCount = Number(counts?.unknownTokensCount ?? 0);
	let tokens: AgentSessionSummary["tokens"] = null;
	if (sessionCount > unknownTokensCount) {
		const [sums] = await db
			.select({
				inputTokens: sql<number>`coalesce(sum(json_extract(u.value, '$.inputTokens')), 0)`,
				outputTokens: sql<number>`coalesce(sum(json_extract(u.value, '$.outputTokens')), 0)`,
				cacheReadTokens: sql<number>`coalesce(sum(json_extract(u.value, '$.cacheReadTokens')), 0)`,
				cacheCreationTokens: sql<number>`coalesce(sum(json_extract(u.value, '$.cacheCreationTokens')), 0)`,
			})
			.from(agentSessions)
			.innerJoin(sql`json_each(${agentSessions.usage}) as u`, sql`true`)
			.where(where);
		const inputTokens = Number(sums?.inputTokens ?? 0);
		const outputTokens = Number(sums?.outputTokens ?? 0);
		const cacheReadTokens = Number(sums?.cacheReadTokens ?? 0);
		const cacheCreationTokens = Number(sums?.cacheCreationTokens ?? 0);
		tokens = {
			inputTokens,
			outputTokens,
			cacheReadTokens,
			cacheCreationTokens,
			totalTokens:
				inputTokens + outputTokens + cacheReadTokens + cacheCreationTokens,
		};
	}
	return {
		sessionCount,
		tokens,
		unknownTokensCount,
		agentTimeMs:
			counts?.agentTimeMs == null ? null : Number(counts.agentTimeMs),
		unknownAgentTimeCount: Number(counts?.unknownAgentTimeCount ?? 0),
	};
}

/**
 * The facts per-agent token stats are built from, for every session matching
 * the filter that runs as an agent (see buildAgentTokenStats).
 */
/**
 * The sessions matching a filter that reference any issue or pull request
 * (their `refs` is set), unpaged: the caller reads which ones each names.
 */
export async function listAgentSessionsWithRefs(
	db: Database,
	filter: AgentSessionFilter,
): Promise<AgentSessionRow[]> {
	return db
		.select()
		.from(agentSessions)
		.where(
			and(...agentSessionConditions(filter), isNotNull(agentSessions.refs)),
		)
		.orderBy(desc(lastActivityAt), desc(agentSessions.id));
}

export async function listAgentSessionTokenFacts(
	db: Database,
	filter: AgentSessionFilter,
): Promise<AgentTokenStatsSession[]> {
	const rows = await db
		.select({
			agentId: agentSessions.agentId,
			userId: agentSessions.userId,
			botName: agentSessions.claimedBotName,
			projectId: agentSessions.projectId,
			startedAt: agentSessions.startedAt,
			usage: agentSessions.usage,
		})
		.from(agentSessions)
		.where(and(...agentSessionConditions(filter)));
	return rows.flatMap((row) =>
		row.agentId ? [{ ...row, agentId: row.agentId }] : [],
	);
}

export async function getAgentSessionById(
	db: Database,
	id: string,
): Promise<AgentSessionRow | undefined> {
	const [row] = await db
		.select()
		.from(agentSessions)
		.where(eq(agentSessions.id, id))
		.limit(1);
	return row;
}

// Ids bound per statement (plus the owner), under D1's 100-parameter cap.
const SESSION_ID_CHUNK = 90;

/**
 * The user's own sessions in one workspace among the given ids — the ones a
 * work entry there may be linked to. A link asserts "my work came from this
 * session", so another user's session never qualifies, even one the caller
 * can read.
 */
export async function listOwnAgentSessionsByIds(
	db: Database,
	{
		userId,
		workspaceId,
		ids,
	}: { userId: string; workspaceId: string; ids: string[] },
): Promise<AgentSessionRow[]> {
	const rows: AgentSessionRow[] = [];
	for (let i = 0; i < ids.length; i += SESSION_ID_CHUNK) {
		rows.push(
			...(await db
				.select()
				.from(agentSessions)
				.where(
					and(
						eq(agentSessions.userId, userId),
						eq(agentSessions.workspaceId, workspaceId),
						inArray(agentSessions.id, ids.slice(i, i + SESSION_ID_CHUNK)),
					),
				)),
		);
	}
	return rows;
}

/**
 * The user's own sessions in one workspace with the agent's own session id
 * (Claude Code's `session.id`) — the session a work entry is logged from.
 * One per product at most.
 */
export async function listOwnAgentSessionsByExternalId(
	db: Database,
	{
		userId,
		workspaceId,
		externalSessionId,
	}: { userId: string; workspaceId: string; externalSessionId: string },
): Promise<AgentSessionRow[]> {
	return db
		.select()
		.from(agentSessions)
		.where(
			and(
				eq(agentSessions.userId, userId),
				eq(agentSessions.workspaceId, workspaceId),
				eq(agentSessions.externalSessionId, externalSessionId),
			),
		);
}

const MAX_LINK_CANDIDATES = 50;

/**
 * The user's own sessions in one workspace that ran in a repository (its
 * normalized remote URL, compared case-insensitively) and started since a
 * time — the candidates logging work from GitHub links to an issue.
 */
export async function listOwnAgentSessionsByRepo(
	db: Database,
	{
		userId,
		workspaceId,
		repositoryUrl,
		since,
	}: {
		userId: string;
		workspaceId: string;
		repositoryUrl: string;
		since: Date;
	},
): Promise<AgentSessionRow[]> {
	return (
		db
			.select()
			.from(agentSessions)
			.where(
				and(
					eq(agentSessions.userId, userId),
					eq(agentSessions.workspaceId, workspaceId),
					eq(
						sql`lower(${agentSessions.repositoryUrl})`,
						repositoryUrl.toLowerCase(),
					),
					gte(agentSessions.startedAt, since),
				),
			)
			.orderBy(desc(lastActivityAt), desc(agentSessions.id))
			// Linking caps links per entry anyway; bound the candidate read too.
			.limit(MAX_LINK_CANDIDATES)
	);
}

/**
 * The agent sessions linked to a work entry, filtered by the same access as
 * the workspace's session list so a link never widens visibility: a viewer
 * sees only the linked sessions they could already read. The workspace is
 * pinned, so a link can never surface a session from elsewhere. Bounded by
 * `limit` (the write path caps links per entry).
 */
export async function listAgentSessionsForWorkEntry(
	db: Database,
	{
		workEntryId,
		workspaceId,
		access,
		limit,
	}: {
		workEntryId: string;
		workspaceId: string;
		access: EntryAccessScope;
		limit: number;
	},
): Promise<AgentSessionRow[]> {
	const scope = scopeCondition({ kind: "workspace", workspaceId, access });
	return db
		.select(getTableColumns(agentSessions))
		.from(agentSessions)
		.innerJoin(
			workEntryAgentEntries,
			eq(workEntryAgentEntries.agentSessionId, agentSessions.id),
		)
		.where(and(eq(workEntryAgentEntries.workEntryId, workEntryId), scope))
		.orderBy(desc(lastActivityAt), desc(agentSessions.id))
		.limit(limit);
}

/**
 * The user's own sessions to delete — the given ids, or every session that
 * arrived through one of their ingest tokens — with each one's workspace, so
 * the caller can check them before deleting.
 */
export async function listOwnAgentSessionsForDelete(
	db: Database,
	userId: string,
	target: { ids: string[] } | { ingestTokenId: string },
): Promise<Array<{ id: string; workspaceId: string | null }>> {
	const select = (match: SQL) =>
		db
			.select({ id: agentSessions.id, workspaceId: agentSessions.workspaceId })
			.from(agentSessions)
			.where(and(eq(agentSessions.userId, userId), match));
	if (!("ids" in target)) {
		return select(eq(agentSessions.ingestTokenId, target.ingestTokenId));
	}
	// Chunked like the delete, so the ids and the owner stay within D1's cap.
	const rows: Array<{ id: string; workspaceId: string | null }> = [];
	for (let i = 0; i < target.ids.length; i += SESSION_ID_CHUNK) {
		rows.push(
			...(await select(
				inArray(agentSessions.id, target.ids.slice(i, i + SESSION_ID_CHUNK)),
			)),
		);
	}
	return rows;
}

/**
 * Deletes the user's own sessions among `ids`; their events and agent-time
 * samples cascade. Returns how many went away. The owner scope is applied in
 * SQL too, so a row that changed hands meanwhile is never deleted.
 *
 * A session carried over from V1 keeps its V1 id, and its V1 row and model
 * calls are still read by the V1 endpoints, so they are deleted with it.
 */
export async function deleteOwnAgentSessions(
	db: Database,
	userId: string,
	ids: string[],
): Promise<number> {
	let count = 0;
	for (let i = 0; i < ids.length; i += SESSION_ID_CHUNK) {
		const rows = await db
			.delete(agentSessions)
			.where(
				and(
					eq(agentSessions.userId, userId),
					inArray(agentSessions.id, ids.slice(i, i + SESSION_ID_CHUNK)),
				),
			)
			.returning({ id: agentSessions.id });
		count += rows.length;
		if (rows.length > 0)
			await deleteV1Copies(
				db,
				userId,
				rows.map((r) => r.id),
			);
	}
	return count;
}

/** Deletes the V1 rows a deleted, carried-over session was copied from. */
async function deleteV1Copies(
	db: Database,
	userId: string,
	ids: string[],
): Promise<void> {
	const v1 = and(
		eq(agentEntries.ownerUserId, userId),
		inArray(agentEntries.id, ids),
	);
	await db.delete(agentEvents).where(
		sql`exists (select 1 from ${agentEntries} where ${v1}
			and ${agentEntries.agentId} = ${agentEvents.agentId}
			and ${agentEntries.sessionId} = ${agentEvents.sessionId})`,
	);
	await db.delete(agentEntries).where(v1);
}

// Every real timezone's offset is a whole multiple of 15 minutes, so a
// 15-minute bucket of UTC time never straddles a local midnight.
const ACTIVITY_BUCKET_MS = 15 * 60_000;

const addKnown = (a: number | null, b: number | null) =>
	a === null ? b : b === null ? a : a + b;

/**
 * The Agent activity page's rows: the user's own sessions started within
 * [from, to] (inclusive local dates in `timezone`), in Other or in a workspace
 * they are a member of, grouped by destination, agent, bot, and the local day
 * each started on. Tokens are summed in SQL from `usage` per 15-minute bucket,
 * then the buckets are folded into local days. A session whose usage is
 * unknown adds nothing and marks its group instead (unknown is never 0).
 */
export async function listOwnAgentActivity(
	db: Database,
	filter: { userId: string; from: string; to: string; timezone: string },
): Promise<AgentActivityRow[]> {
	// A session whose usage is unknown keeps one row through the left join, so
	// it is still counted as unknown; a known empty usage adds 0.
	const tokens = (key: string) =>
		sql<
			number | null
		>`sum(case when ${agentSessions.usage} is null then null else coalesce(json_extract(u.value, ${`$.${key}`}), 0) end)`;
	// Inlined, not bound: a bound number may arrive as a REAL, which would
	// turn the integer division into a fractional one.
	const bucket = sql<number>`${agentSessions.startedAt} / ${sql.raw(String(ACTIVITY_BUCKET_MS))}`;
	const rows = await db
		.select({
			workspaceId: agentSessions.workspaceId,
			projectId: agentSessions.projectId,
			agentId: agentSessions.agentId,
			botName: agentSessions.claimedBotName,
			bucket,
			inputTokens: tokens("inputTokens"),
			outputTokens: tokens("outputTokens"),
			unknownTokens: sql<number>`max(${agentSessions.usage} is null)`,
		})
		.from(agentSessions)
		.leftJoin(sql`json_each(${agentSessions.usage}) as u`, sql`true`)
		.where(
			and(
				eq(agentSessions.userId, filter.userId),
				// Ingest always sets the agent; the column is nullable only for
				// D1's sake (see the schema).
				isNotNull(agentSessions.agentId),
				gte(
					agentSessions.startedAt,
					new Date(zonedDateTimeToUtc(filter.from, "00:00", filter.timezone)),
				),
				lt(
					agentSessions.startedAt,
					new Date(
						zonedDateTimeToUtc(
							shiftDays(filter.to, 1),
							"00:00",
							filter.timezone,
						),
					),
				),
				or(
					isNull(agentSessions.workspaceId),
					inArray(agentSessions.workspaceId, memberWorkspaceIds(filter.userId)),
				),
			),
		)
		.groupBy(
			agentSessions.workspaceId,
			agentSessions.projectId,
			agentSessions.agentId,
			agentSessions.claimedBotName,
			bucket,
		);

	const days = new Map<string, AgentActivityRow>();
	for (const row of rows) {
		const date = todayInTimezone(
			filter.timezone,
			new Date(Number(row.bucket) * ACTIVITY_BUCKET_MS),
		);
		const inputTokens =
			row.inputTokens === null ? null : Number(row.inputTokens);
		const outputTokens =
			row.outputTokens === null ? null : Number(row.outputTokens);
		const unknownTokens = Number(row.unknownTokens) === 1;
		const key = JSON.stringify([
			row.workspaceId,
			row.projectId,
			row.agentId,
			row.botName,
			date,
		]);
		const day = days.get(key);
		if (day) {
			day.inputTokens = addKnown(day.inputTokens, inputTokens);
			day.outputTokens = addKnown(day.outputTokens, outputTokens);
			day.unknownTokens ||= unknownTokens;
		} else {
			days.set(key, {
				workspaceId: row.workspaceId,
				projectId: row.projectId,
				agentId: row.agentId as string,
				botName: row.botName,
				date,
				inputTokens,
				outputTokens,
				unknownTokens,
			});
		}
	}
	return [...days.values()];
}

/**
 * Moves the sessions that still match `movable` to a destination and keeps
 * their events' denormalized workspace in step; returns how many moved. The
 * caller's eligibility check ran in an earlier read, so it is repeated in the
 * update: a session assigned or resolved by ingest in between is left alone,
 * and its events take the workspace their session ends up with.
 */
async function moveAgentSessions(
	db: Database,
	ids: string[],
	destination: AgentSessionDestination,
	movable: SQL | undefined,
): Promise<number> {
	let moved = 0;
	for (let i = 0; i < ids.length; i += SESSION_ID_CHUNK) {
		const chunk = ids.slice(i, i + SESSION_ID_CHUNK);
		const [updated] = await db.batch([
			db
				.update(agentSessions)
				.set(destination)
				.where(and(inArray(agentSessions.id, chunk), movable))
				.returning({ id: agentSessions.id }),
			db
				.update(agentSessionEvents)
				.set({
					workspaceId: sql`(select ${agentSessions.workspaceId} from ${agentSessions} where ${agentSessions.id} = ${agentSessionEvents.agentSessionId})`,
				})
				.where(inArray(agentSessionEvents.agentSessionId, chunk)),
		]);
		moved += updated.length;
	}
	return moved;
}

/** A user's own session in Other. */
function ownOther(userId: string): SQL | undefined {
	return and(
		eq(agentSessions.userId, userId),
		isNull(agentSessions.workspaceId),
	);
}

/**
 * Assigns one of the user's own sessions in Other to a workspace they are a
 * live member of (docs/data-model.md, Destination), optionally to one of its
 * projects. Ingest never moves an assigned session. Returns false when the
 * session is not the user's, is not in Other, or the workspace or project
 * does not qualify.
 */
export async function assignOwnAgentSession(
	db: Database,
	input: {
		userId: string;
		sessionId: string;
		workspaceId: string;
		projectId: string | null;
	},
): Promise<boolean> {
	const { userId, sessionId, workspaceId, projectId } = input;
	if (!(await canPlaceInWorkspace(db, userId, workspaceId))) return false;
	if (projectId) {
		const project = await db
			.select({ id: projects.id })
			.from(projects)
			.where(
				and(eq(projects.id, projectId), eq(projects.workspaceId, workspaceId)),
			)
			.get();
		if (!project) return false;
	}
	const moved = await moveAgentSessions(
		db,
		[sessionId],
		{ workspaceId, projectId, destinationSource: "assigned" },
		ownOther(userId),
	);
	return moved === 1;
}

/**
 * After a repository mapping is created from the Agent activity page, moves
 * the user's own sessions of that repository that are still unresolved in
 * Other into the mapping's project — as ingest would have placed them — when
 * the user may be placed there. Sessions in Other by an explicit destination
 * stay (the client chose otherwise), and other users' sessions are never
 * moved: their Other is private to them. Returns how many moved.
 */
export async function moveOwnOtherSessionsToMapping(
	db: Database,
	input: { userId: string; repoFullName: string },
): Promise<number> {
	const { userId, repoFullName } = input;
	const destination = await resolveAgentSessionDestination(db, {
		userId,
		repositoryUrl: `https://github.com/${repoFullName}`,
	});
	if (!destination?.workspaceId) return 0;
	const unresolved = and(
		ownOther(userId),
		isNull(agentSessions.destinationSource),
	);
	const candidates = await db
		.select({
			id: agentSessions.id,
			repositoryUrl: agentSessions.repositoryUrl,
		})
		.from(agentSessions)
		.where(and(unresolved, isNotNull(agentSessions.repositoryUrl)));
	const ids = candidates
		.filter(
			(row) =>
				row.repositoryUrl &&
				repoFullNameFromUrl(row.repositoryUrl) === repoFullName,
		)
		.map((row) => row.id);
	return moveAgentSessions(db, ids, destination, unresolved);
}

/**
 * Links from the user's own sessions to their own work entries. A link is only
 * ever made by the session's user, so the entries are theirs. Like the rest of
 * the Agent activity page, it reads only sessions and entries in Other or a
 * workspace the user is still a member of.
 */
function ownSessionWorkEntryLinks(db: Database, userId: string, where: SQL) {
	return db
		.select()
		.from(workEntryAgentEntries)
		.innerJoin(
			workEntries,
			eq(workEntries.id, workEntryAgentEntries.workEntryId),
		)
		.innerJoin(
			agentSessions,
			eq(agentSessions.id, workEntryAgentEntries.agentSessionId),
		)
		.where(
			and(
				where,
				scopeCondition({ kind: "own", userId }),
				eq(workEntries.userId, userId),
				inArray(workEntries.workspaceId, memberWorkspaceIds(userId)),
			),
		)
		.$dynamic();
}

/**
 * Which of the user's sessions have a work entry of theirs linked, in one
 * query (the ids go as one JSON parameter, so a page of any size fits D1's
 * bound-parameter limit).
 */
export async function ownAgentSessionsWithWorkEntries(
	db: Database,
	userId: string,
	sessionIds: string[],
): Promise<Set<string>> {
	if (sessionIds.length === 0) return new Set();
	const rows = await ownSessionWorkEntryLinks(
		db,
		userId,
		sql`${workEntryAgentEntries.agentSessionId} in (select value from json_each(${JSON.stringify(sessionIds)}))`,
	);
	return new Set(
		rows.map((row) => row.work_entry_agent_entries.agentSessionId),
	);
}
