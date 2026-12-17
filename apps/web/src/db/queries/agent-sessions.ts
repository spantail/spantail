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
import type { BatchItem } from "drizzle-orm/batch";
import { alias } from "drizzle-orm/sqlite-core";
import {
	type AgentProviderAccountFacts,
	type AgentSessionBatch,
	type AgentSessionCall,
	type AgentSessionCallFacts,
	type AgentSessionDestinationSource,
	type AgentSessionEventInput,
	type AgentSessionProduct,
	type AgentSessionSummaryFact,
	type AgentTimeSampleInput,
	aiAgentAccount,
	aiAgentAccountKey,
	CODEX_OTEL_REQUEST_ID_PREFIX,
	repoFullNameFromUrl,
	shiftDays,
	zonedDateTimeToUtc,
} from "#core";

import type { Database } from "../index";
import {
	agentSessionEvents,
	agentSessions,
	agentSessionTimeSamples,
	aiAgents,
	workEntryAgentEntries,
} from "../schema/agent-sessions";
import {
	projects,
	workEntries,
	workspaceMembers,
	workspaces,
} from "../schema/domain";
import { githubRepoMappings } from "../schema/github";
import {
	type CredentialSelectionRef,
	selectionCondition,
} from "./credential-access";
import { type EntryAccessScope, entryAccessCondition } from "./entry-access";

// Records go to D1 as one JSON parameter per statement, and D1 caps a parameter
// at 2 MB. This many model calls stay under it even when every field is at its
// limit (docs/security.md) and every character needs a six-byte JSON escape.
const EVENTS_PER_STATEMENT = 300;

// The end of the range of request ids that start with the provisional prefix:
// the prefix with its last character, `:`, moved to the next one.
const CODEX_OTEL_REQUEST_ID_END = "otel;";

// How long after a Codex call was exported its session file may record it, for
// the two to be matched. Codex writes both when the response completes, a few
// milliseconds apart.
const CODEX_MATCH_WINDOW_MS = 1000;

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
 * A session that stands on its own, as opposed to a Codex subagent: a
 * subagent's row is part of its top-level session, whose tokens and times
 * include it, so every read of sessions leaves it out (docs/data-model.md,
 * Codex subagents).
 */
const isTopLevel = isNull(agentSessions.topLevelSessionId);

/** A user's session by the product's own id, with what may stop its writes. */
async function findSession(
	db: Database,
	userId: string,
	product: AgentSessionProduct,
	productSessionId: string,
) {
	const topLevel = alias(agentSessions, "top_level");
	return db
		.select({
			id: agentSessions.id,
			repositoryUrl: agentSessions.repositoryUrl,
			topLevelSessionId: agentSessions.topLevelSessionId,
			workspaceArchivedAt: workspaces.archivedAt,
		})
		.from(agentSessions)
		.leftJoin(topLevel, eq(topLevel.id, agentSessions.topLevelSessionId))
		.leftJoin(
			workspaces,
			eq(
				workspaces.id,
				sql`coalesce(${topLevel.workspaceId}, ${agentSessions.workspaceId})`,
			),
		)
		.where(
			and(
				eq(agentSessions.userId, userId),
				eq(agentSessions.product, product),
				eq(agentSessions.productSessionId, productSessionId),
			),
		)
		.get();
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
 * - events are keyed by request id and agent-time samples by their interval;
 *   a repeat only fills in the facts of a call that were still unknown;
 * - tokens and agent time grow by the rows that were actually new, so a repeat
 *   adds nothing and the session's other rows are not read; the provisional
 *   calls a Codex re-read replaces are taken off again.
 *
 * All of it is one transaction, whatever the number of records: D1 runs
 * batches one after another, so each adds to what the one before it left, and
 * a failed one leaves nothing behind for its retry to count twice.
 *
 * The destination is resolved (see {@link resolveAgentSessionDestination})
 * when the session is created and again when its repository URL first
 * arrives, or whenever the request carries an explicit destination. A session
 * its user assigned is never moved, and a re-sent or backfilled batch does
 * not re-resolve a session, so a mapping change applies to future sessions
 * only. Nothing is recorded for a session whose workspace is archived.
 *
 * `topLevelProductSessionId` makes the session a subagent of that session of
 * the same user and product, which is created when it has not arrived yet (see
 * {@link subagentLinkWrites}). From then on its tokens also count in the
 * top-level session, whose start and end take it in; it has no destination.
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
		topLevelProductSessionId?: string;
	},
): Promise<string> {
	const { userId, ingestTokenId, batch, explicit, facts } = input;
	const existing = await findSession(
		db,
		userId,
		batch.product,
		batch.productSessionId,
	);
	// An archived workspace is read-only: a session in one stays as it was,
	// and what arrives for it is dropped — not rejected, so the exporter does
	// not retry it.
	if (existing?.workspaceArchivedAt) return existing.id;
	// A subagent stays with the top-level session it was first reported under.
	const newTopLevelId = existing?.topLevelSessionId
		? undefined
		: input.topLevelProductSessionId;
	if (newTopLevelId) {
		const topLevel = await findSession(
			db,
			userId,
			batch.product,
			newTopLevelId,
		);
		if (topLevel?.workspaceArchivedAt) return topLevel.id;
	}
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
	const isSubagent = Boolean(existing?.topLevelSessionId || newTopLevelId);
	const destination =
		!isSubagent &&
		(explicit || (batch.repositoryUrl !== null && !existing?.repositoryUrl))
			? await resolveAgentSessionDestination(db, {
					userId,
					repositoryUrl: batch.repositoryUrl,
					explicit,
				})
			: null;
	// The re-read is the authority on Codex's calls up to its latest one.
	const rereadThrough =
		batch.product === "codex"
			? batch.events.reduce<Date | null>(
					(latest, e) =>
						e.requestId.startsWith(CODEX_OTEL_REQUEST_ID_PREFIX) ||
						(latest && latest >= e.timestamp)
							? latest
							: e.timestamp,
					null,
				)
			: null;
	// The guard is re-checked against the stored row: an explicit destination
	// replaces anything but a user's assignment; a mapping only places a
	// session nothing has decided yet whose repository URL is new.
	const movable = and(
		isTopLevel,
		destination?.destinationSource === "explicit"
			? sql`coalesce(${agentSessions.destinationSource}, '') <> 'assigned'`
			: sql`${agentSessions.destinationSource} is null and ${agentSessions.repositoryUrl} is null`,
	);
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
			productSessionId: batch.productSessionId,
			repositoryUrl: batch.repositoryUrl,
			providerAccount: batch.providerAccount,
			claimedBotName: facts?.claimedBotName ?? null,
			title: facts?.title ?? null,
			branches: facts?.branch ? [facts.branch] : null,
			refs: facts?.refs ?? null,
			startedAt: batch.startedAt,
			endedAt: batch.endedAt,
			rereadThrough,
			...destination,
		})
		.onConflictDoUpdate({
			target: [
				agentSessions.userId,
				agentSessions.product,
				agentSessions.productSessionId,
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
				rereadThrough: sql`max(coalesce(${agentSessions.rereadThrough}, excluded.reread_through), coalesce(excluded.reread_through, ${agentSessions.rereadThrough}))`,
				// Totals without a call behind them come from V1 (docs/data-model.md,
				// Migration from V1); the session's own calls replace them. V1 had
				// Claude Code sessions only.
				...(batch.product === "claude_code" &&
					batch.events.length > 0 && {
						usage: sql`case when exists (select 1 from ${agentSessionEvents} e where e.agent_session_id = "agent_sessions"."id") then "agent_sessions"."usage" end`,
					}),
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
	const bySessionId = (column: "id" | "top_level", productSessionId: string) =>
		sql`(select ${column === "id" ? sql`s.id` : sql`coalesce(s.top_level_session_id, s.id)`} from ${agentSessions} s where s.user_id = ${userId} and s.product = ${batch.product} and s.product_session_id = ${productSessionId})`;
	const sessionId = bySessionId("id", batch.productSessionId);
	const [[session]] = await db.batch([
		upsert,
		...(newTopLevelId
			? [
					// Its top-level session may not have arrived yet. What the
					// subagent knows of it stands until the session itself reports.
					db
						.insert(agentSessions)
						.values({
							id: crypto.randomUUID(),
							userId,
							ingestTokenId,
							product: batch.product,
							agentId: agent.id,
							productSessionId: newTopLevelId,
							startedAt: batch.startedAt,
						})
						.onConflictDoNothing(),
					...subagentLinkWrites(
						db,
						sessionId,
						bySessionId("top_level", newTopLevelId),
					),
				]
			: []),
		...(destination || newTopLevelId
			? [moveEventsWithSession(db, sessionId)]
			: []),
		...eventWrites(db, {
			sessionId,
			ingestTokenId,
			events: batch.events,
			product: batch.product,
		}),
		...agentTimeWrites(db, sessionId, batch.agentTime),
		...(batch.product === "codex"
			? [extendTopLevelSession(db, sessionId)]
			: []),
	]);
	if (!session) throw new Error("agent session upsert returned no row");
	return session.id;
}

/**
 * The statements that make a session a subagent of its top-level session:
 * the tokens it has so far — OpenTelemetry often reports it before a hook
 * names its top-level session — and the work entries linked to it go over, and
 * it gives up its destination. The reference stays one level deep: `topLevelId`
 * is the named session's own top-level session when it has one, and a session
 * that has subagents does not become one. Nothing changes when it already is a
 * subagent.
 */
function subagentLinkWrites(
	db: Database,
	sessionId: SQL,
	topLevelId: SQL,
): BatchItem<"sqlite">[] {
	const linkable = sql`exists (
		select 1 from ${agentSessions} s
		where s.id = ${sessionId}
			and s.top_level_session_id is null
			and s.id <> ${topLevelId}
			and not exists (select 1 from ${agentSessions} c where c.top_level_session_id = s.id)
	)`;
	return [
		db
			.update(agentSessions)
			.set({
				usage: usageOf(sql`
					${usageRows(sql`"agent_sessions"."usage"`)}
					union all
					${usageRows(sql`(select s.usage from ${agentSessions} s where s.id = ${sessionId})`)}
				`),
			})
			.where(and(eq(agentSessions.id, topLevelId), linkable)),
		db
			.insert(workEntryAgentEntries)
			.select(
				sql`select l.work_entry_id, ${topLevelId}, l.created_at
					from ${workEntryAgentEntries} l
					where l.agent_session_id = ${sessionId} and ${linkable}`,
			)
			.onConflictDoNothing(),
		db
			.delete(workEntryAgentEntries)
			.where(
				and(eq(workEntryAgentEntries.agentSessionId, sessionId), linkable),
			),
		db
			.update(agentSessions)
			.set({
				topLevelSessionId: topLevelId,
				workspaceId: null,
				projectId: null,
				destinationSource: null,
			})
			.where(and(eq(agentSessions.id, sessionId), linkable)),
	];
}

/**
 * Brings a subagent's top-level session in step with what the subagent
 * reported: it spans the subagent's times, and runs as the subagent's agent
 * when that says more about the account. Does nothing for other sessions.
 */
function extendTopLevelSession(db: Database, sessionId: SQL) {
	const rank = (agentId: SQL) =>
		sql`coalesce((select ${accountKindRank(sql`a.account_key`)} from ${aiAgents} a where a.id = ${agentId}), -1)`;
	return db
		.update(agentSessions)
		.set({
			startedAt: sql`min("agent_sessions"."started_at", sub.started_at)`,
			endedAt: sql`max(coalesce("agent_sessions"."ended_at", sub.ended_at), coalesce(sub.ended_at, "agent_sessions"."ended_at"))`,
			agentId: sql`case when ${rank(sql`sub.agent_id`)} > ${rank(sql`"agent_sessions"."agent_id"`)} then sub.agent_id else "agent_sessions"."agent_id" end`,
			providerAccount: sql`coalesce("agent_sessions"."provider_account", sub.provider_account)`,
		})
		.from(sql`${agentSessions} sub`)
		.where(
			sql`sub.id = ${sessionId} and "agent_sessions"."id" = sub.top_level_session_id`,
		);
}

/**
 * Brings the events' denormalized workspace in step after the session's
 * destination may have changed. A session's events always share one workspace,
 * so one of them tells whether there is anything to move; when there is not,
 * the update looks up no session and reads no other event.
 */
function moveEventsWithSession(db: Database, sessionId: SQL) {
	const workspace = sql`(select ${agentSessions.workspaceId} from ${agentSessions} where ${agentSessions.id} = ${sessionId})`;
	const anEventsWorkspace = sql`(select e.workspace_id from ${agentSessionEvents} e where e.agent_session_id = ${sessionId} limit 1)`;
	return db
		.update(agentSessionEvents)
		.set({ workspaceId: workspace })
		.where(
			sql`${agentSessionEvents.agentSessionId} = case when ${anEventsWorkspace} is not ${workspace} then ${sessionId} end`,
		);
}

/** A call's tokens as `rows` of {@link usageOf}; `sign` -1 takes them off. */
const tokenRow = (sign: 1 | -1) =>
	sql.raw(
		`${sign} as sign, model, input_tokens, output_tokens, cache_read_tokens, cache_creation_tokens`,
	);

/** Tokens per model already added up, as rows of {@link usageOf}. */
const usageRows = (usage: SQL) => sql`
	select 1 as sign,
		json_extract(u.value, '$.model') as model,
		json_extract(u.value, '$.inputTokens') as input_tokens,
		json_extract(u.value, '$.outputTokens') as output_tokens,
		json_extract(u.value, '$.cacheReadTokens') as cache_read_tokens,
		json_extract(u.value, '$.cacheCreationTokens') as cache_creation_tokens
	from json_each(coalesce(${usage}, '[]')) u`;

/**
 * Tokens per model, added up from `rows`; null without any. A model whose
 * calls were all taken off again is left out.
 */
const usageOf = (rows: SQL) => sql`(
	select json_group_array(json_object(
		'model', model,
		'inputTokens', input_tokens,
		'outputTokens', output_tokens,
		'cacheReadTokens', cache_read_tokens,
		'cacheCreationTokens', cache_creation_tokens
	))
	from (
		select model,
			sum(sign * input_tokens) as input_tokens,
			sum(sign * output_tokens) as output_tokens,
			sum(sign * cache_read_tokens) as cache_read_tokens,
			sum(sign * cache_creation_tokens) as cache_creation_tokens
		from (${rows})
		group by model
		having min(sign) > 0 or sum(sign * (input_tokens + output_tokens + cache_read_tokens + cache_creation_tokens)) <> 0
		order by model
	)
	having count(*) > 0
)`;

/** The facts of a call that a source may leave out. */
const CALL_FACTS = [
	"reasoningOutputTokens",
	"effort",
	"serviceTier",
	"speed",
	"subagentId",
	"durationMs",
	"timeToFirstChunkMs",
] as const satisfies (keyof AgentSessionCallFacts)[];

/**
 * What a call that is already stored takes from its repeat: the facts still
 * unknown, and the earlier of the two times (Claude Code's export and
 * transcript differ by milliseconds). A row nothing would change is not written.
 */
const fillCall = {
	target: [agentSessionEvents.agentSessionId, agentSessionEvents.requestId],
	set: {
		timestamp: sql`min(${agentSessionEvents.timestamp}, excluded.timestamp)`,
		...Object.fromEntries(
			CALL_FACTS.map((fact) => {
				const column = agentSessionEvents[fact];
				return [
					fact,
					sql`coalesce(${column}, excluded.${sql.identifier(column.name)})`,
				];
			}),
		),
	},
	setWhere: or(
		sql`excluded.timestamp < ${agentSessionEvents.timestamp}`,
		...CALL_FACTS.map((fact) => {
			const column = agentSessionEvents[fact];
			return sql`(${column} is null and excluded.${sql.identifier(column.name)} is not null)`;
		}),
	),
};

// A Codex call in the queries below, by its table alias. The unary plus keeps
// the request id from being used to look rows up: these go by time.
const isProvisional = (call: SQL) =>
	sql`(+${call}.request_id >= ${CODEX_OTEL_REQUEST_ID_PREFIX} and +${call}.request_id < ${CODEX_OTEL_REQUEST_ID_END})`;
const sameTokens = (a: SQL, b: SQL) =>
	sql`(${a}.model = ${b}.model and ${a}.input_tokens = ${b}.input_tokens and ${a}.output_tokens = ${b}.output_tokens and ${a}.cache_read_tokens = ${b}.cache_read_tokens and ${a}.cache_creation_tokens = ${b}.cache_creation_tokens)`;
/** `reread` is the first re-read call since `otel`, soon enough, and alike. */
const isMatch = (otel: SQL, reread: SQL) =>
	sql`${reread}.timestamp between ${otel}.timestamp and ${otel}.timestamp + ${CODEX_MATCH_WINDOW_MS}
		and not ${isProvisional(reread)}
		and ${sameTokens(otel, reread)}
		and not exists (
			select 1 from ${agentSessionEvents} x
			where x.agent_session_id = ${reread}.agent_session_id
				and x.timestamp >= ${otel}.timestamp and x.timestamp < ${reread}.timestamp
				and not ${isProvisional(sql`x`)}
		)`;
/** Two re-read calls that the same provisional call could stand for. */
const areAlike = (a: SQL, b: SQL) =>
	sql`${b}.agent_session_id = ${a}.agent_session_id
		and ${b}.timestamp between ${a}.timestamp - ${CODEX_MATCH_WINDOW_MS} and ${a}.timestamp + ${CODEX_MATCH_WINDOW_MS}
		and ${b}.id <> ${a}.id
		and not ${isProvisional(b)}
		and ${sameTokens(a, b)}`;

const hasAlike = (call: SQL) =>
	sql`exists (select 1 from ${agentSessionEvents} b where ${areAlike(call, sql`b`)})`;

/**
 * Carries the time to first chunk, which only Codex's export has, over to the
 * re-read calls that were just `stored`, from the provisional calls they are
 * about to replace. It is carried over only between two calls that can stand
 * for nothing but each other; otherwise it stays unknown. Each re-read call
 * remembers what it was matched with, so a candidate that arrives later takes
 * the value back, and every order of arrival ends the same.
 */
function matchRereadCalls(
	db: Database,
	stored: (call: SQL) => SQL,
): BatchItem<"sqlite">[] {
	const [otel, reread] = [sql`o`, sql`r`];
	return [
		db
			.update(agentSessionEvents)
			.set({
				otelTimestamp: sql`case when m.matches = 1 then m.otel_timestamp else 0 end`,
				timeToFirstChunkMs: sql`case when m.matches = 1 and not m.alike then m.first_chunk end`,
			})
			.from(
				sql`(
					select r.id as id, count(*) as matches, min(o.timestamp) as otel_timestamp, min(o.time_to_first_chunk_ms) as first_chunk,
						${hasAlike(reread)} as alike
					from ${agentSessionEvents} r cross join ${agentSessionEvents} o
					where ${stored(reread)}
						and o.agent_session_id = r.agent_session_id
						and o.timestamp between r.timestamp - ${CODEX_MATCH_WINDOW_MS} and r.timestamp
						and ${isProvisional(otel)}
						and ${isMatch(otel, reread)}
					group by r.id
				) m`,
			)
			.where(sql`"agent_session_events"."id" = m.id`),
		// Earlier ones too alike to the new ones to tell which was exported.
		db
			.update(agentSessionEvents)
			.set({ timeToFirstChunkMs: null })
			.where(
				sql`${agentSessionEvents.id} in (
					select b.id from ${agentSessionEvents} a cross join ${agentSessionEvents} b
					where ${stored(sql`a`)} and ${areAlike(sql`a`, sql`b`)}
						and b.time_to_first_chunk_ms is not null
				)`,
			),
	];
}

/**
 * The same for provisional calls (`calls`, as rows) that arrive after the
 * re-read that covers them, and so are not stored.
 */
function matchLateProvisionalCalls(db: Database, sessionId: SQL, calls: SQL) {
	const [otel, reread] = [sql`o`, sql`r`];
	return db
		.update(agentSessionEvents)
		.set({
			otelTimestamp: sql`m.otel_timestamp`,
			timeToFirstChunkMs: sql`case when m.otel_timestamp <> 0 and not m.alike then m.first_chunk end`,
		})
		.from(
			sql`(
				select r.id as id,
					case when count(distinct o.timestamp) = 1 and coalesce(r.otel_timestamp, o.timestamp) = o.timestamp
						then o.timestamp else 0 end as otel_timestamp,
					min(o.time_to_first_chunk_ms) as first_chunk,
					${hasAlike(reread)} as alike
				from (${calls}) o cross join ${agentSessionEvents} r
				where r.agent_session_id = ${sessionId} and ${isMatch(otel, reread)}
				group by r.id
			) m`,
		)
		.where(
			sql`"agent_session_events"."id" = m.id and "agent_session_events"."otel_timestamp" is not m.otel_timestamp`,
		);
}

/**
 * The statements that store a session's model calls and bring its tokens in
 * step, to run in the transaction that upserted the session.
 *
 * Codex's export has no per-call id, so its OTel-derived calls (request id
 * `otel:<time>`) are provisional and the re-read of its session files — keyed
 * by the response id — is authoritative (docs/data-model.md, Idempotency). A
 * re-read therefore deletes the provisional calls up to its latest call, and a
 * provisional call arriving after the re-read that covers it is not stored, so
 * the result is the same in any order; calls after the re-read's coverage stay
 * until the next one. Either way the provisional call's time to first chunk goes
 * to the re-read one (see {@link matchRereadCalls}).
 */
function eventWrites(
	db: Database,
	input: {
		sessionId: SQL;
		ingestTokenId: string;
		events: AgentSessionEventInput[];
		product: AgentSessionProduct;
	},
): BatchItem<"sqlite">[] {
	const { sessionId, ingestTokenId, events, product } = input;
	if (events.length === 0) return [];
	const isCodex = product === "codex";
	// A request holds either kind: each comes by a path of its own.
	const isReread =
		isCodex &&
		events.some((e) => !e.requestId.startsWith(CODEX_OTEL_REQUEST_ID_PREFIX));
	// The ids of this request's events share a random prefix, so the ones that
	// were stored — not a repeat of an earlier call — are one range of ids.
	const idPrefix = crypto.randomUUID().slice(0, -12);
	const storedAs = (call: SQL) =>
		sql`${call}.id between ${`${idPrefix}${"0".repeat(12)}`} and ${`${idPrefix}${"f".repeat(12)}`}`;
	const stored = storedAs(sql`e`);
	// Provisional request ids are one range of the index, so this reads only those.
	const superseded = sql`e.agent_session_id = ${sessionId}
		and e.request_id >= ${CODEX_OTEL_REQUEST_ID_PREFIX}
		and e.request_id < ${CODEX_OTEL_REQUEST_ID_END}
		and +e.timestamp <= (select ${agentSessions.rereadThrough} from ${agentSessions} where ${agentSessions.id} = ${sessionId})`;

	const writes: BatchItem<"sqlite">[] = [];
	const createdAt = Date.now();
	for (let i = 0; i < events.length; i += EVENTS_PER_STATEMENT) {
		const rows = events
			.slice(i, i + EVENTS_PER_STATEMENT)
			.map((e) => [
				e.requestId,
				e.timestamp.getTime(),
				e.model,
				e.inputTokens,
				e.outputTokens,
				e.cacheReadTokens,
				e.cacheCreationTokens,
				e.attributes,
				...CALL_FACTS.map((fact) => e[fact]),
			]);
		const json = JSON.stringify(rows);
		const field = (index: number) =>
			sql`json_extract(j.value, ${sql.raw(`'$[${index}]'`)})`;
		const fact = (name: (typeof CALL_FACTS)[number]) =>
			field(8 + CALL_FACTS.indexOf(name));
		const columns: Record<keyof typeof agentSessionEvents.$inferSelect, SQL> = {
			id: sql`${idPrefix} || printf('%012x', ${i} + j.key)`,
			agentSessionId: sql`s.id`,
			workspaceId: sql`s.workspace_id`,
			ingestTokenId: sql`${ingestTokenId}`,
			requestId: field(0),
			timestamp: field(1),
			model: field(2),
			inputTokens: field(3),
			outputTokens: field(4),
			cacheReadTokens: field(5),
			cacheCreationTokens: field(6),
			attributes: field(7),
			reasoningOutputTokens: fact("reasoningOutputTokens"),
			effort: fact("effort"),
			serviceTier: fact("serviceTier"),
			speed: fact("speed"),
			subagentId: fact("subagentId"),
			durationMs: fact("durationMs"),
			timeToFirstChunkMs: fact("timeToFirstChunkMs"),
			otelTimestamp: sql`null`,
			createdAt: sql`${createdAt}`,
		};
		// In the order the insert names them: the table's.
		const selected = Object.keys(getTableColumns(agentSessionEvents)).map(
			(name) => columns[name as keyof typeof columns],
		);
		writes.push(
			db
				.insert(agentSessionEvents)
				.select(
					sql`select ${sql.join(selected, sql`, `)}
						from ${agentSessions} s cross join json_each(${json}) j
						where s.id = ${sessionId} and (
							s.reread_through is null
							or ${field(1)} > s.reread_through
							or ${field(0)} < ${CODEX_OTEL_REQUEST_ID_PREFIX}
							or ${field(0)} >= ${CODEX_OTEL_REQUEST_ID_END}
						)`,
				)
				.onConflictDoUpdate(fillCall),
		);
		if (isCodex && !isReread) {
			writes.push(
				matchLateProvisionalCalls(
					db,
					sessionId,
					sql`select ${field(1)} as timestamp, ${field(2)} as model,
						${field(3)} as input_tokens, ${field(4)} as output_tokens,
						${field(5)} as cache_read_tokens, ${field(6)} as cache_creation_tokens,
						${fact("timeToFirstChunkMs")} as time_to_first_chunk_ms
						from json_each(${json}) j`,
				),
			);
		}
	}

	// The tokens of the calls that are new, less those of the calls they
	// replace, go to the session and, for a subagent, to its top-level session.
	const changes = [
		usageRows(sql`"agent_sessions"."usage"`),
		sql`select ${tokenRow(1)} from ${agentSessionEvents} e where ${stored}`,
		...(isReread
			? [
					sql`select ${tokenRow(-1)} from ${agentSessionEvents} e where ${superseded}`,
				]
			: []),
	];
	writes.push(
		db
			.update(agentSessions)
			.set({ usage: usageOf(sql.join(changes, sql` union all `)) })
			.where(
				and(
					sql`${agentSessions.id} in (${sessionId}, (select s.top_level_session_id from ${agentSessions} s where s.id = ${sessionId}))`,
					or(
						sql`exists (select 1 from ${agentSessionEvents} e where ${stored})`,
						isReread
							? sql`exists (select 1 from ${agentSessionEvents} e where ${superseded})`
							: undefined,
					),
				),
			),
	);
	if (isReread) {
		writes.push(
			...matchRereadCalls(db, storedAs),
			db
				.delete(agentSessionEvents)
				.where(
					sql`${agentSessionEvents.id} in (select e.id from ${agentSessionEvents} e where ${superseded})`,
				),
		);
	}
	return writes;
}

/**
 * The statements that add a session's new agent-time samples to its agent
 * time and store them, to run in the transaction that upserted the session.
 * The sum comes first, while a sample that is not stored yet is a new one.
 */
function agentTimeWrites(
	db: Database,
	sessionId: SQL,
	samples: AgentTimeSampleInput[],
): BatchItem<"sqlite">[] {
	if (samples.length === 0) return [];
	const rows = JSON.stringify(
		samples.map((s) => [s.startTimeUnixNano, s.timeUnixNano, s.durationMs]),
	);
	// One row per interval, the first when a request repeats one (`min(key)`
	// picks the row the duration is read from).
	const unstored = sql`
		select start_nano, end_nano, duration_ms from (
			select json_extract(value, '$[0]') as start_nano,
				json_extract(value, '$[1]') as end_nano,
				json_extract(value, '$[2]') as duration_ms,
				min(key)
			from json_each(${rows})
			group by 1, 2
		)
		where not exists (
			select 1 from ${agentSessionTimeSamples} t
			where t.agent_session_id = ${sessionId}
				and t.start_time_unix_nano = start_nano
				and t.time_unix_nano = end_nano
		)`;
	return [
		db
			.update(agentSessions)
			.set({
				agentTimeMs: sql`coalesce("agent_sessions"."agent_time_ms", 0) + added.ms`,
			})
			.from(sql`(select sum(duration_ms) as ms from (${unstored})) added`)
			.where(and(eq(agentSessions.id, sessionId), sql`added.ms is not null`)),
		db
			.insert(agentSessionTimeSamples)
			.select(
				sql`select ${sessionId}, start_nano, end_nano, duration_ms from (${unstored})`,
			),
	];
}

/**
 * Which agent sessions a read addresses: one workspace's, filtered by the
 * caller's access in it, or the caller's own unclassified ones (visible to
 * nobody else, admins included). See docs/permissions.md.
 */
export type AgentSessionReadScope =
	| { kind: "workspace"; workspaceId: string; access: EntryAccessScope }
	| { kind: "unclassified"; userId: string }
	| {
			kind: "ingestToken";
			userId: string;
			ingestTokenId: string;
			selection?: CredentialSelectionRef;
	  }
	// The user's own sessions on the Agent activity page: in Other or in a
	// workspace they are a member of — in one of them (`workspaceId`), in
	// Other (null), or anywhere (undefined). A credential's `selection`
	// narrows both, as for a workspace's sessions.
	| {
			kind: "own";
			userId: string;
			workspaceId?: string | null;
			selection?: CredentialSelectionRef;
	  };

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

/**
 * The sessions a read scope may see (see AgentSessionReadScope); never a
 * subagent's row.
 */
export function scopeCondition(scope: AgentSessionReadScope): SQL | undefined {
	return and(isTopLevel, sessionsInScope(scope));
}

function sessionsInScope(scope: AgentSessionReadScope): SQL | undefined {
	const selected =
		(scope.kind === "ingestToken" || scope.kind === "own") && scope.selection
			? selectionCondition(agentSessions, scope.selection)
			: undefined;
	// The sessions that began on one of the user's devices: only the user's
	// own, in any workspace or unclassified.
	if (scope.kind === "ingestToken") {
		return and(
			eq(agentSessions.ingestTokenId, scope.ingestTokenId),
			eq(agentSessions.userId, scope.userId),
			selected,
		);
	}
	if (scope.kind === "own") {
		const own = eq(agentSessions.userId, scope.userId);
		if (scope.workspaceId === null) {
			return and(own, isNull(agentSessions.workspaceId), selected);
		}
		const member = inArray(
			agentSessions.workspaceId,
			memberWorkspaceIds(scope.userId),
		);
		if (scope.workspaceId) {
			return and(
				own,
				eq(agentSessions.workspaceId, scope.workspaceId),
				member,
				selected,
			);
		}
		return and(own, or(isNull(agentSessions.workspaceId), member), selected);
	}
	if (scope.kind === "unclassified") {
		return and(
			isNull(agentSessions.workspaceId),
			eq(agentSessions.userId, scope.userId),
		);
	}
	// The access predicate's `self` branch has no workspace of its own, so the
	// workspace is always pinned too. A session without a project is
	// private to its user (and the workspace's admins).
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
		isTopLevel,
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

/** The facts a session summary is built from, for every matching session. */
export async function listAgentSessionSummaryFacts(
	db: Database,
	filter: AgentSessionFilter,
): Promise<AgentSessionSummaryFact[]> {
	return db
		.select({
			agentId: agentSessions.agentId,
			product: agentSessions.product,
			userId: agentSessions.userId,
			workspaceId: agentSessions.workspaceId,
			projectId: agentSessions.projectId,
			botName: agentSessions.claimedBotName,
			startedAt: agentSessions.startedAt,
			agentTimeMs: agentSessions.agentTimeMs,
			usage: agentSessions.usage,
		})
		.from(agentSessions)
		.where(and(...agentSessionConditions(filter)));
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

export async function getAgentSessionById(
	db: Database,
	id: string,
): Promise<AgentSessionRow | undefined> {
	const [row] = await db
		.select()
		.from(agentSessions)
		.where(and(eq(agentSessions.id, id), isTopLevel))
		.limit(1);
	return row;
}

/**
 * A session's model calls, oldest first, its subagents' among them. The caller
 * checks that the session may be read.
 */
export async function listAgentSessionCalls(
	db: Database,
	sessionId: string,
	page: { limit: number; offset: number },
): Promise<AgentSessionCall[]> {
	const { requestId, timestamp } = agentSessionEvents;
	const rows = await db
		.select({
			requestId,
			timestamp,
			model: agentSessionEvents.model,
			inputTokens: agentSessionEvents.inputTokens,
			outputTokens: agentSessionEvents.outputTokens,
			cacheReadTokens: agentSessionEvents.cacheReadTokens,
			cacheCreationTokens: agentSessionEvents.cacheCreationTokens,
			reasoningOutputTokens: agentSessionEvents.reasoningOutputTokens,
			effort: agentSessionEvents.effort,
			serviceTier: agentSessionEvents.serviceTier,
			speed: agentSessionEvents.speed,
			subagentId: sql<
				string | null
			>`case when ${isTopLevel} then ${agentSessionEvents.subagentId} else ${agentSessions.productSessionId} end`,
			durationMs: agentSessionEvents.durationMs,
			timeToFirstChunkMs: agentSessionEvents.timeToFirstChunkMs,
		})
		.from(agentSessionEvents)
		.innerJoin(
			agentSessions,
			eq(agentSessions.id, agentSessionEvents.agentSessionId),
		)
		.where(
			or(
				eq(agentSessions.id, sessionId),
				eq(agentSessions.topLevelSessionId, sessionId),
			),
		)
		// Calls of the same time keep one order, whatever order they arrived in:
		// the request id is the session's own, the session id tells subagents
		// apart.
		.orderBy(
			asc(timestamp),
			asc(requestId),
			asc(agentSessionEvents.agentSessionId),
		)
		.limit(page.limit)
		.offset(page.offset);
	return rows.map((row) => ({
		...row,
		requestId: row.requestId.startsWith(CODEX_OTEL_REQUEST_ID_PREFIX)
			? null
			: row.requestId,
		timestamp: row.timestamp.toISOString(),
	}));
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
						isTopLevel,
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
 * (Claude Code's `session.id`) — the session a work entry is logged from; for
 * a subagent's id, its top-level session. One per product at most.
 */
export async function listOwnAgentSessionsByExternalId(
	db: Database,
	{
		userId,
		workspaceId,
		productSessionId,
	}: { userId: string; workspaceId: string; productSessionId: string },
): Promise<AgentSessionRow[]> {
	return db
		.select()
		.from(agentSessions)
		.where(
			and(
				eq(agentSessions.userId, userId),
				eq(agentSessions.workspaceId, workspaceId),
				sql`${agentSessions.id} in (
					select coalesce(s.top_level_session_id, s.id) from ${agentSessions} s
					where s.user_id = ${userId} and s.product_session_id = ${productSessionId}
				)`,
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
					isTopLevel,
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
 * began on one of their signed-in devices — with each one's workspace and
 * project, so the caller can check them before deleting.
 */
export async function listOwnAgentSessionsForDelete(
	db: Database,
	userId: string,
	target: { ids: string[] } | { ingestTokenId: string },
): Promise<
	Array<{ id: string; workspaceId: string | null; projectId: string | null }>
> {
	const select = (match: SQL) =>
		db
			.select({
				id: agentSessions.id,
				workspaceId: agentSessions.workspaceId,
				projectId: agentSessions.projectId,
			})
			.from(agentSessions)
			.where(and(isTopLevel, eq(agentSessions.userId, userId), match));
	if (!("ids" in target)) {
		return select(eq(agentSessions.ingestTokenId, target.ingestTokenId));
	}
	// Chunked like the delete, so the ids and the owner stay within D1's cap.
	const rows: Array<{
		id: string;
		workspaceId: string | null;
		projectId: string | null;
	}> = [];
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
 * Deletes the user's own sessions among `ids`; their subagents, events, and
 * agent-time samples cascade. Returns how many went away. The owner scope is applied in
 * SQL too, so a row that changed hands meanwhile is never deleted.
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
					isTopLevel,
					eq(agentSessions.userId, userId),
					inArray(agentSessions.id, ids.slice(i, i + SESSION_ID_CHUNK)),
				),
			)
			.returning({ id: agentSessions.id });
		count += rows.length;
	}
	return count;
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
		isTopLevel,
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
