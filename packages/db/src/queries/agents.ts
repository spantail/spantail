import {
	MAX_LINKED_AGENT_ENTRIES,
	shiftDays,
	todayInTimezone,
	zonedDateTimeToUtc,
} from "@spantail/core";
import {
	and,
	asc,
	desc,
	eq,
	getTableColumns,
	gte,
	inArray,
	isNull,
	lt,
	type SQL,
	sql,
} from "drizzle-orm";

import type { Database } from "../index";
import {
	agentEntries,
	type agentEvents,
	agents,
	workEntryAgentEntries,
} from "../schema/agents";
import { type EntryAccessScope, entryAccessCondition } from "./entry-access";

export type AgentRow = typeof agents.$inferSelect;
export type AgentEntryRow = typeof agentEntries.$inferSelect;
export type AgentEventRow = typeof agentEvents.$inferSelect;
// A session's last-activity instant: events-fed sessions advance `endedAt` to
// the latest event timestamp on every ingest batch, so it doubles as "last
// active at"; summary-path rows may lack it and fall back to `startedAt`.
// Shared sort key for every session listing.
const lastActivityAt = () =>
	sql`coalesce(${agentEntries.endedAt}, ${agentEntries.startedAt})`;

// --- agents (account-scoped registry) ---

/**
 * Resolves agent ids to their display name and type. Used to label agent
 * activity in reports (mirrors `listUsersByIds` / `listProjectsByIds`).
 */
export async function listAgentsByIds(
	db: Database,
	ids: string[],
): Promise<Array<Pick<AgentRow, "id" | "name" | "type">>> {
	if (ids.length === 0) return [];
	return db
		.select({ id: agents.id, name: agents.name, type: agents.type })
		.from(agents)
		.where(inArray(agents.id, ids));
}

export async function getAgentById(
	db: Database,
	id: string,
): Promise<AgentRow | undefined> {
	return db.select().from(agents).where(eq(agents.id, id)).get();
}

/**
 * The caller's own V1 agents with at least one entry in the workspace, naming
 * the agent behind a work entry's sessions. Scoped to the caller so members
 * never see each other's agents.
 */
export async function listWorkspaceAgents(
	db: Database,
	workspaceId: string,
	userId: string,
): Promise<Array<Pick<AgentRow, "id" | "type" | "name">>> {
	const active = await db
		.selectDistinct({ id: agents.id, type: agents.type, name: agents.name })
		.from(agents)
		.innerJoin(agentEntries, eq(agentEntries.agentId, agents.id))
		.where(
			and(
				eq(agents.userId, userId),
				eq(agentEntries.workspaceId, workspaceId),
				isNull(agents.archivedAt),
			),
		);
	// Code-point order (matching SQLite's default BINARY collation) keeps the
	// order stable across runtimes, unlike locale-dependent localeCompare.
	// id breaks name ties so the order is fully deterministic, not sort-stability
	// dependent.
	return active.sort((a, b) => {
		if (a.name !== b.name) return a.name < b.name ? -1 : 1;
		return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
	});
}

// --- agent entries ---

/**
 * Rows for the given ids, backing the ownership pre-checks of work-entry
 * linking. The caller caps `ids` at
 * MAX_LINKED_AGENT_ENTRIES (50), well under D1's 100-bound-parameter cap, so
 * one statement suffices.
 */
export async function getAgentEntriesByIds(
	db: Database,
	ids: string[],
): Promise<AgentEntryRow[]> {
	if (ids.length === 0) return [];
	return db.select().from(agentEntries).where(inArray(agentEntries.id, ids));
}

/**
 * Recent agent entries of one user whose session context mentions a
 * repository URL — the candidate set for linking sessions to a GitHub issue
 * at log time. The LIKE on the JSON context is a cheap prefilter only;
 * callers must re-verify `context.repositories` in JS before trusting a row
 * (the substring could occur in another facet).
 */
export async function listAgentEntriesByRepo(
	db: Database,
	opts: {
		workspaceId: string;
		ownerUserId: string;
		repoUrl: string;
		since: Date;
		limit?: number;
	},
): Promise<AgentEntryRow[]> {
	return db
		.select()
		.from(agentEntries)
		.where(
			and(
				eq(agentEntries.workspaceId, opts.workspaceId),
				eq(agentEntries.ownerUserId, opts.ownerUserId),
				gte(agentEntries.startedAt, opts.since),
				sql`${agentEntries.context} like '%' || ${opts.repoUrl} || '%'`,
			),
		)
		.orderBy(desc(lastActivityAt()))
		.limit(opts.limit ?? 50);
}

/**
 * The caller's own agent entries for one external session id — the "I am
 * logging from inside this session" linking signal. sessionId is only unique
 * per agent, so a user running several agents could in principle produce
 * multiple rows; all of them are the caller's own within the workspace, so
 * every row is linkable.
 */
export async function listAgentEntriesBySession(
	db: Database,
	opts: { workspaceId: string; ownerUserId: string; sessionId: string },
): Promise<AgentEntryRow[]> {
	return db
		.select()
		.from(agentEntries)
		.where(
			and(
				eq(agentEntries.workspaceId, opts.workspaceId),
				eq(agentEntries.ownerUserId, opts.ownerUserId),
				eq(agentEntries.sessionId, opts.sessionId),
			),
		)
		.orderBy(desc(agentEntries.startedAt));
}

interface AgentEntryFilter {
	workspaceId: string;
	// When set, restricts to entries logged for this owner. Callers scope it to
	// the requesting user so members see only their own agents' activity.
	ownerUserId?: string;
	agentId?: string;
	// Inclusive local-date range, interpreted in `timezone` and converted to a
	// `startedAt` instant range. Agent entries carry no stored date.
	from?: string;
	to?: string;
	// The viewing user's timezone: agent days are derived from `startedAt` in it,
	// both for range filtering and for the per-day buckets returned to callers.
	timezone: string;
	// Project ACL: restricts results to agent entries the caller may read.
	access?: EntryAccessScope;
}

function agentEntryConditions(query: AgentEntryFilter) {
	const conditions = [eq(agentEntries.workspaceId, query.workspaceId)];
	if (query.ownerUserId) {
		conditions.push(eq(agentEntries.ownerUserId, query.ownerUserId));
	}
	if (query.agentId) conditions.push(eq(agentEntries.agentId, query.agentId));
	// Convert the local-date window to a half-open [from 00:00, to+1 00:00) instant
	// range in the viewer's timezone, so a session is in-range on the same day the
	// per-day buckets place it.
	if (query.from) {
		const lo = new Date(
			zonedDateTimeToUtc(query.from, "00:00", query.timezone),
		);
		conditions.push(gte(agentEntries.startedAt, lo));
	}
	if (query.to) {
		const hi = new Date(
			zonedDateTimeToUtc(shiftDays(query.to, 1), "00:00", query.timezone),
		);
		conditions.push(lt(agentEntries.startedAt, hi));
	}
	if (query.access) {
		// Agent activity is private by default: unassigned (no-project) sessions
		// stay owner-only, unlike work entries which are workspace-wide.
		const cond = entryAccessCondition(
			{
				workspaceId: agentEntries.workspaceId,
				projectId: agentEntries.projectId,
				self: agentEntries.ownerUserId,
			},
			query.access,
			{ unassignedWorkspaceWide: false },
		);
		if (cond) conditions.push(cond);
	}
	return conditions;
}

export async function listAgentEntries(
	db: Database,
	query: AgentEntryFilter & { limit: number; offset: number },
): Promise<AgentEntryRow[]> {
	return (
		db
			.select()
			.from(agentEntries)
			.where(and(...agentEntryConditions(query)))
			// Most recently active first, so a long-running session surfaces when it
			// moves. `id` breaks ties so pagination is stable (no rows duplicated or
			// skipped across pages).
			.orderBy(desc(lastActivityAt()), desc(agentEntries.id))
			.limit(query.limit)
			.offset(query.offset)
	);
}

/**
 * Fetches agent sessions for a resolved report scope: the multi-workspace,
 * multi-owner analogue of `listWorkEntriesForReport`. Agent entries carry no
 * stored date, so the inclusive local-date window is converted to a half-open
 * `startedAt` instant range in the report timezone (same as `agentEntryConditions`).
 * ACL is private-by-default (`unassignedWorkspaceWide: false`), unlike work
 * entries. Unpaginated — the caller bounds the scan with `from`/`to`.
 */
export async function listAgentEntriesForReport(
	db: Database,
	query: {
		workspaceIds: string[];
		projectIds?: string[];
		ownerUserIds?: string[];
		from: string;
		to: string;
		timezone: string;
		access?: EntryAccessScope;
	},
): Promise<AgentEntryRow[]> {
	if (query.workspaceIds.length === 0) return [];
	const lo = new Date(zonedDateTimeToUtc(query.from, "00:00", query.timezone));
	const hi = new Date(
		zonedDateTimeToUtc(shiftDays(query.to, 1), "00:00", query.timezone),
	);
	const conditions: SQL[] = [
		inArray(agentEntries.workspaceId, query.workspaceIds),
		gte(agentEntries.startedAt, lo),
		lt(agentEntries.startedAt, hi),
	];
	if (query.projectIds?.length)
		conditions.push(inArray(agentEntries.projectId, query.projectIds));
	if (query.ownerUserIds?.length)
		conditions.push(inArray(agentEntries.ownerUserId, query.ownerUserIds));
	if (query.access) {
		const cond = entryAccessCondition(
			{
				workspaceId: agentEntries.workspaceId,
				projectId: agentEntries.projectId,
				self: agentEntries.ownerUserId,
			},
			query.access,
			{ unassignedWorkspaceWide: false },
		);
		if (cond) conditions.push(cond);
	}
	return db
		.select()
		.from(agentEntries)
		.where(and(...conditions))
		.orderBy(asc(lastActivityAt()), asc(agentEntries.id));
}

/**
 * The agent sessions linked to a work entry (`work_entry_agent_entries`),
 * filtered by the same private-by-default ACL as `listAgentEntries` so a link
 * never widens visibility: a viewer sees only the subset of linked sessions
 * they could already read directly. Bounded by `MAX_LINKED_AGENT_ENTRIES`.
 *
 * Scoped to `workspaceId` (the work entry's workspace) like `listAgentEntries`:
 * the ACL's `self` branch has no workspace predicate, so this guard ensures a
 * corrupt/legacy cross-workspace link row can never surface a foreign session.
 * `access` is required — this is an ACL-filtered read, never an unscoped one.
 */
export async function listAgentEntriesForWorkEntry(
	db: Database,
	{
		workEntryId,
		workspaceId,
		access,
	}: { workEntryId: string; workspaceId: string; access: EntryAccessScope },
): Promise<AgentEntryRow[]> {
	const cond = entryAccessCondition(
		{
			workspaceId: agentEntries.workspaceId,
			projectId: agentEntries.projectId,
			self: agentEntries.ownerUserId,
		},
		access,
		{ unassignedWorkspaceWide: false },
	);
	const conditions: SQL[] = [
		eq(workEntryAgentEntries.workEntryId, workEntryId),
		eq(agentEntries.workspaceId, workspaceId),
	];
	if (cond) conditions.push(cond);
	return (
		db
			.select(getTableColumns(agentEntries))
			.from(agentEntries)
			.innerJoin(
				workEntryAgentEntries,
				eq(workEntryAgentEntries.agentEntryId, agentEntries.id),
			)
			.where(and(...conditions))
			// Chronological by last activity, `id` breaking ties for a stable order.
			.orderBy(asc(lastActivityAt()), asc(agentEntries.id))
			// The write path caps links at MAX_LINKED_AGENT_ENTRIES per entry; cap the
			// read too so an unexpected surplus (legacy/manual rows) can't make the
			// route read an unbounded set.
			.limit(MAX_LINKED_AGENT_ENTRIES)
	);
}

export interface AgentEntryStatsResult {
	totalMinutes: number;
	totalTokens: number;
	totalInputTokens: number;
	totalOutputTokens: number;
	entryCount: number;
	byDate: Array<{
		date: string;
		minutes: number;
		tokens: number;
		inputTokens: number;
		outputTokens: number;
		count: number;
	}>;
	byAgent: Array<{
		agentId: string;
		minutes: number;
		tokens: number;
		count: number;
	}>;
}

/**
 * Aggregates entries matching the same filters as `listAgentEntries`. Per-day
 * buckets are computed in application code from each session's `startedAt` in
 * the viewer's timezone — SQLite/D1 has no IANA-timezone date functions, and the
 * day is a read-time projection rather than a stored value. Token buckets are
 * extracted in SQL so only a few numbers (not the full `usage` JSON) per row are
 * materialized. The caller supplies a bounded `from`/`to` window (required by
 * `agentEntryStatsQuerySchema`), so the scan is never open-ended.
 */
export async function getAgentEntryStats(
	db: Database,
	query: AgentEntryFilter,
): Promise<AgentEntryStatsResult> {
	const conditions = agentEntryConditions(query);
	// Token buckets live inside the usage JSON; entries without usage count as 0.
	const tokenBucket = (key: string) =>
		sql<number>`coalesce(json_extract(${agentEntries.usage}, ${`$.${key}`}), 0)`.mapWith(
			Number,
		);
	const rows = await db
		.select({
			agentId: agentEntries.agentId,
			startedAt: agentEntries.startedAt,
			// Session-time stats count active (idle-excluded) time when events
			// exist, falling back to the wall-clock span on summary-path rows.
			durationMinutes:
				sql<number>`coalesce(${agentEntries.activeDurationMinutes}, ${agentEntries.durationMinutes})`.mapWith(
					Number,
				),
			tokens: tokenBucket("totalTokens"),
			inputTokens: tokenBucket("inputTokens"),
			outputTokens: tokenBucket("outputTokens"),
		})
		.from(agentEntries)
		.where(and(...conditions));

	type DayBucket = AgentEntryStatsResult["byDate"][number];
	type AgentBucket = AgentEntryStatsResult["byAgent"][number];
	const byDateMap = new Map<string, DayBucket>();
	const byAgentMap = new Map<string, AgentBucket>();
	let totalMinutes = 0;
	let totalTokens = 0;
	let totalInputTokens = 0;
	let totalOutputTokens = 0;

	for (const row of rows) {
		const date = todayInTimezone(query.timezone, row.startedAt);
		const { durationMinutes: minutes, tokens, inputTokens, outputTokens } = row;

		const day = byDateMap.get(date) ?? {
			date,
			minutes: 0,
			tokens: 0,
			inputTokens: 0,
			outputTokens: 0,
			count: 0,
		};
		day.minutes += minutes;
		day.tokens += tokens;
		day.inputTokens += inputTokens;
		day.outputTokens += outputTokens;
		day.count += 1;
		byDateMap.set(date, day);

		const agent = byAgentMap.get(row.agentId) ?? {
			agentId: row.agentId,
			minutes: 0,
			tokens: 0,
			count: 0,
		};
		agent.minutes += minutes;
		agent.tokens += tokens;
		agent.count += 1;
		byAgentMap.set(row.agentId, agent);

		totalMinutes += minutes;
		totalTokens += tokens;
		totalInputTokens += inputTokens;
		totalOutputTokens += outputTokens;
	}

	const byDate = [...byDateMap.values()].sort((a, b) =>
		a.date.localeCompare(b.date),
	);
	const byAgent = [...byAgentMap.values()].sort((a, b) => b.tokens - a.tokens);

	return {
		totalMinutes,
		totalTokens,
		totalInputTokens,
		totalOutputTokens,
		entryCount: rows.length,
		byDate,
		byAgent,
	};
}
