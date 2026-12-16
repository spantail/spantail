import type { WorkEntryGroupKey, WorkEntrySummary } from "@spantail/core";
import {
	and,
	asc,
	desc,
	eq,
	getTableColumns,
	gte,
	inArray,
	lte,
	or,
	sql,
} from "drizzle-orm";

import type { Database } from "../index";
import { agentSessions, workEntryAgentEntries } from "../schema/agent-sessions";
import { workEntries, workspaceMembers } from "../schema/domain";
import { workEntryGithubLinks } from "../schema/github";
import { scopeCondition } from "./agent-sessions";
import { type EntryAccessScope, entryAccessCondition } from "./entry-access";

export type WorkEntryRow = typeof workEntries.$inferSelect;
export type WorkEntryInsert = Omit<
	typeof workEntries.$inferInsert,
	"id" | "createdAt" | "updatedAt"
>;
export type WorkEntryPatch = Partial<
	Pick<
		WorkEntryRow,
		| "projectId"
		| "entryDate"
		| "durationMinutes"
		| "startedAt"
		| "endedAt"
		| "description"
		| "note"
		| "tags"
	>
>;

/** A GitHub issue or pull request a work entry carries. */
export interface WorkEntryGithubRefValue {
	repo: string;
	number: number;
}

/**
 * The links of a work entry: the agent sessions it is linked to and the
 * GitHub issues and pull requests it carries. Callers validate ownership of
 * `agentSessionIds` and cap both lists (MAX_LINKED_AGENT_SESSIONS at 2 bound
 * parameters per row, MAX_WORK_ENTRY_GITHUB_REFS at 3) so each insert stays
 * under D1's 100-parameter cap.
 */
export interface WorkEntryLinks {
	agentSessionIds?: string[];
	githubRefs?: WorkEntryGithubRefValue[];
}

/** Insert statements for an entry's links; empty lists insert nothing. */
export function workEntryLinkInserts(
	db: Database,
	workEntryId: string,
	links: WorkEntryLinks,
) {
	const statements = [];
	const sessionIds = [...new Set(links.agentSessionIds ?? [])];
	if (sessionIds.length > 0) {
		statements.push(
			db
				.insert(workEntryAgentEntries)
				.values(
					sessionIds.map((agentSessionId) => ({ workEntryId, agentSessionId })),
				),
		);
	}
	const refs = new Map<string, WorkEntryGithubRefValue>();
	for (const ref of links.githubRefs ?? []) {
		const repo = ref.repo.toLowerCase();
		refs.set(`${repo}#${ref.number}`, { repo, number: ref.number });
	}
	if (refs.size > 0) {
		statements.push(
			db.insert(workEntryGithubLinks).values(
				[...refs.values()].map((ref) => ({
					workEntryId,
					repoFullName: ref.repo,
					number: ref.number,
				})),
			),
		);
	}
	return statements;
}

/**
 * Inserts a work entry with its links in one db.batch (D1's implicit
 * transaction), so a session deleted between the route's ownership pre-check
 * and this insert fails the FK and rolls back the entry too — nothing
 * half-written.
 */
export async function createWorkEntry(
	db: Database,
	values: WorkEntryInsert,
	links: WorkEntryLinks = {},
): Promise<WorkEntryRow> {
	const id = crypto.randomUUID();
	const [rows] = await db.batch([
		db
			.insert(workEntries)
			.values({ id, ...values })
			.returning(),
		...workEntryLinkInserts(db, id, links),
	]);
	const row = rows[0];
	if (!row) throw new Error("work entry insert returned no row");
	return row;
}

// The ids of one `in (...)` lookup, under D1's 100-bound-parameter cap.
const GITHUB_REF_LOOKUP_CHUNK = 100;

/**
 * The GitHub issues and pull requests each given entry carries, ordered by
 * repo and number. Entries without any map to an empty list.
 */
export async function listGithubRefsForWorkEntries(
	db: Database,
	workEntryIds: string[],
): Promise<Map<string, WorkEntryGithubRefValue[]>> {
	const ids = [...new Set(workEntryIds)];
	const refs = new Map<string, WorkEntryGithubRefValue[]>(
		ids.map((id) => [id, []]),
	);
	for (let i = 0; i < ids.length; i += GITHUB_REF_LOOKUP_CHUNK) {
		const rows = await db
			.select()
			.from(workEntryGithubLinks)
			.where(
				inArray(
					workEntryGithubLinks.workEntryId,
					ids.slice(i, i + GITHUB_REF_LOOKUP_CHUNK),
				),
			)
			.orderBy(
				asc(workEntryGithubLinks.repoFullName),
				asc(workEntryGithubLinks.number),
			);
		for (const row of rows) {
			refs
				.get(row.workEntryId)
				?.push({ repo: row.repoFullName, number: row.number });
		}
	}
	return refs;
}

/** Work time logged on one GitHub issue or pull request. */
export interface GithubRefWorkTotal extends WorkEntryGithubRefValue {
	totalMinutes: number;
	entryCount: number;
}

/**
 * Per issue or pull request, the work time and number of the entries in a
 * workspace that carry it, whoever logged them and whenever — counting only
 * entries the caller may read, so a total never reveals hidden work. Refs
 * carried by no readable entry are left out. Callers cap `refs` at
 * MAX_WORK_ENTRY_GITHUB_REFS (2 bound parameters each).
 */
export async function sumWorkForGithubRefs(
	db: Database,
	query: {
		workspaceId: string;
		refs: WorkEntryGithubRefValue[];
		access: EntryAccessScope;
	},
): Promise<GithubRefWorkTotal[]> {
	if (query.refs.length === 0) return [];
	const access = entryAccessCondition(
		{
			workspaceId: workEntries.workspaceId,
			projectId: workEntries.projectId,
			self: workEntries.userId,
		},
		query.access,
		{ unassignedWorkspaceWide: true },
	);
	return db
		.select({
			repo: workEntryGithubLinks.repoFullName,
			number: workEntryGithubLinks.number,
			totalMinutes: sql<number>`sum(${workEntries.durationMinutes})`.mapWith(
				Number,
			),
			entryCount: sql<number>`count(*)`.mapWith(Number),
		})
		.from(workEntryGithubLinks)
		.innerJoin(
			workEntries,
			eq(workEntryGithubLinks.workEntryId, workEntries.id),
		)
		.where(
			and(
				eq(workEntries.workspaceId, query.workspaceId),
				access,
				or(
					...query.refs.map((ref) =>
						and(
							eq(workEntryGithubLinks.repoFullName, ref.repo.toLowerCase()),
							eq(workEntryGithubLinks.number, ref.number),
						),
					),
				),
			),
		)
		.groupBy(workEntryGithubLinks.repoFullName, workEntryGithubLinks.number);
}

/** One readable work entry carrying one issue or pull request. */
export interface GithubWorkRow {
	repo: string;
	number: number;
	workEntryId: string;
	userId: string;
	entryDate: string;
	durationMinutes: number;
}

/**
 * Every issue or pull request the workspace's work entries carry (one
 * project's, one member's, when given), once per entry, whenever logged —
 * counting only entries the caller may read.
 */
export async function listGithubWork(
	db: Database,
	query: {
		workspaceId: string;
		projectId?: string;
		userId?: string;
		access: EntryAccessScope;
	},
): Promise<GithubWorkRow[]> {
	return db
		.select({
			repo: workEntryGithubLinks.repoFullName,
			number: workEntryGithubLinks.number,
			workEntryId: workEntries.id,
			userId: workEntries.userId,
			entryDate: workEntries.entryDate,
			durationMinutes: workEntries.durationMinutes,
		})
		.from(workEntryGithubLinks)
		.innerJoin(
			workEntries,
			eq(workEntryGithubLinks.workEntryId, workEntries.id),
		)
		.where(
			and(
				eq(workEntries.workspaceId, query.workspaceId),
				query.projectId
					? eq(workEntries.projectId, query.projectId)
					: undefined,
				query.userId ? eq(workEntries.userId, query.userId) : undefined,
				entryAccessCondition(
					{
						workspaceId: workEntries.workspaceId,
						projectId: workEntries.projectId,
						self: workEntries.userId,
					},
					query.access,
					{ unassignedWorkspaceWide: true },
				),
			),
		);
}

/**
 * The workspace's work entries carrying one issue or pull request that the
 * caller may read, optionally only one project's and one member's, newest
 * first.
 */
export async function listGithubRefEntries(
	db: Database,
	query: {
		workspaceId: string;
		projectId?: string;
		userId?: string;
		access: EntryAccessScope;
		repo: string;
		number: number;
	},
): Promise<WorkEntryRow[]> {
	const rows = await db
		.select({ entry: workEntries })
		.from(workEntryGithubLinks)
		.innerJoin(
			workEntries,
			eq(workEntryGithubLinks.workEntryId, workEntries.id),
		)
		.where(
			and(
				eq(workEntries.workspaceId, query.workspaceId),
				query.projectId
					? eq(workEntries.projectId, query.projectId)
					: undefined,
				query.userId ? eq(workEntries.userId, query.userId) : undefined,
				eq(workEntryGithubLinks.repoFullName, query.repo.toLowerCase()),
				eq(workEntryGithubLinks.number, query.number),
				entryAccessCondition(
					{
						workspaceId: workEntries.workspaceId,
						projectId: workEntries.projectId,
						self: workEntries.userId,
					},
					query.access,
					{ unassignedWorkspaceWide: true },
				),
			),
		)
		.orderBy(desc(workEntries.entryDate), desc(workEntries.createdAt));
	return rows.map((row) => row.entry);
}

/**
 * The work entries linked to one agent session, newest first. A session in a
 * workspace shows the linked entries of that workspace the caller may read; a
 * session in Other — visible to its user alone — shows that user's own, in
 * workspaces they still belong to.
 */
export async function listWorkEntriesForAgentSession(
	db: Database,
	query: {
		agentSessionId: string;
		scope:
			| { kind: "workspace"; workspaceId: string; access: EntryAccessScope }
			| { kind: "own"; userId: string };
		limit: number;
	},
): Promise<WorkEntryRow[]> {
	const scope =
		query.scope.kind === "own"
			? and(
					eq(workEntries.userId, query.scope.userId),
					// Authorship alone is not enough: an entry in a workspace the user
					// has since left stays hidden, as it is everywhere else.
					inArray(
						workEntries.workspaceId,
						db
							.select({ workspaceId: workspaceMembers.workspaceId })
							.from(workspaceMembers)
							.where(eq(workspaceMembers.userId, query.scope.userId)),
					),
				)
			: and(
					eq(workEntries.workspaceId, query.scope.workspaceId),
					entryAccessCondition(
						{
							workspaceId: workEntries.workspaceId,
							projectId: workEntries.projectId,
							self: workEntries.userId,
						},
						query.scope.access,
						{ unassignedWorkspaceWide: true },
					),
				);
	return db
		.select(getTableColumns(workEntries))
		.from(workEntries)
		.innerJoin(
			workEntryAgentEntries,
			eq(workEntryAgentEntries.workEntryId, workEntries.id),
		)
		.where(
			and(
				eq(workEntryAgentEntries.agentSessionId, query.agentSessionId),
				scope,
			),
		)
		.orderBy(desc(workEntries.entryDate), desc(workEntries.createdAt))
		.limit(query.limit);
}

/** Work entry rows with the GitHub issues and pull requests they carry. */
export async function withGithubRefs<T extends { id: string }>(
	db: Database,
	rows: T[],
): Promise<Array<T & { githubRefs: WorkEntryGithubRefValue[] }>> {
	if (rows.length === 0) return [];
	const refs = await listGithubRefsForWorkEntries(
		db,
		rows.map((row) => row.id),
	);
	return rows.map((row) => ({ ...row, githubRefs: refs.get(row.id) ?? [] }));
}

// D1 caps a query at 100 bound parameters; each work-entry row binds 12
// columns (id + 11 fields; createdAt/updatedAt use SQL defaults), so a chunk
// of 8 stays under the cap (96).
const WORK_ENTRY_INSERT_CHUNK = 8;

// The same cap applies to the ids of the ownership pre-check select.
const WORK_ENTRY_ID_SELECT_CHUNK = 100;

/** Insert row with a caller-controlled id (= externalId for idempotent import). */
export type WorkEntryBatchRow = WorkEntryInsert & { id: string };

/**
 * Existing rows for the given ids, reduced to ownership fields. Backs the
 * batch route's guard against client-supplied ids colliding with entries of
 * another user or workspace.
 */
export async function getWorkEntryOwnersByIds(
	db: Database,
	ids: string[],
): Promise<
	Array<Pick<WorkEntryRow, "id" | "workspaceId" | "projectId" | "userId">>
> {
	const owners: Array<
		Pick<WorkEntryRow, "id" | "workspaceId" | "projectId" | "userId">
	> = [];
	for (let i = 0; i < ids.length; i += WORK_ENTRY_ID_SELECT_CHUNK) {
		owners.push(
			...(await db
				.select({
					id: workEntries.id,
					workspaceId: workEntries.workspaceId,
					projectId: workEntries.projectId,
					userId: workEntries.userId,
				})
				.from(workEntries)
				.where(
					inArray(workEntries.id, ids.slice(i, i + WORK_ENTRY_ID_SELECT_CHUNK)),
				)),
		);
	}
	return owners;
}

/** A batch row's id conflicted with an entry of another user or workspace. */
export class WorkEntryOwnershipConflictError extends Error {
	constructor() {
		super("an externalId in the batch belongs to another user or workspace");
		this.name = "WorkEntryOwnershipConflictError";
	}
}

/**
 * Upserts all rows in one db.batch (D1's implicit transaction): any failure
 * rolls back every chunk. A caller-supplied id is the import's externalId, so
 * an id conflict means "the same imported entry, sent again" and updates the
 * row in place. Overwriting is only legal for the same user and workspace:
 * the CASE in the SET forces user_id to NULL — violating its NOT NULL
 * constraint — when a foreign row conflicts, so the statement fails and the
 * whole batch rolls back (surfaced as WorkEntryOwnershipConflictError) even
 * when the conflict raced past the route's friendlier pre-check. Callers must
 * reject duplicate ids within `rows` beforehand — SQLite errors when one
 * statement touches the same row twice.
 */
export async function createWorkEntriesBatch(
	db: Database,
	rows: WorkEntryBatchRow[],
): Promise<void> {
	const sameOwner = sql`${workEntries.userId} = excluded.user_id AND ${workEntries.workspaceId} = excluded.workspace_id`;
	const statements = [];
	for (let i = 0; i < rows.length; i += WORK_ENTRY_INSERT_CHUNK) {
		statements.push(
			db
				.insert(workEntries)
				.values(rows.slice(i, i + WORK_ENTRY_INSERT_CHUNK))
				.onConflictDoUpdate({
					target: workEntries.id,
					set: {
						userId: sql`CASE WHEN ${sameOwner} THEN excluded.user_id ELSE NULL END`,
						projectId: sql`excluded.project_id`,
						entryDate: sql`excluded.entry_date`,
						durationMinutes: sql`excluded.duration_minutes`,
						startedAt: sql`excluded.started_at`,
						endedAt: sql`excluded.ended_at`,
						description: sql`excluded.description`,
						note: sql`excluded.note`,
						tags: sql`excluded.tags`,
						source: sql`excluded.source`,
						// $onUpdate only fires on update(); the upsert path sets it
						// explicitly (and binds no parameter).
						updatedAt: sql`(cast(unixepoch('subsecond') * 1000 as integer))`,
					},
				}),
		);
	}
	const [first, ...rest] = statements;
	if (!first) return;
	try {
		await db.batch([first, ...rest]);
	} catch (error) {
		if (
			error instanceof Error &&
			error.message.includes("NOT NULL constraint failed: work_entries.user_id")
		) {
			throw new WorkEntryOwnershipConflictError();
		}
		throw error;
	}
}

export async function getWorkEntryById(
	db: Database,
	id: string,
): Promise<WorkEntryRow | undefined> {
	return db.select().from(workEntries).where(eq(workEntries.id, id)).get();
}

interface WorkEntryFilter {
	workspaceId: string;
	projectId?: string;
	userId?: string;
	tag?: string;
	agentId?: string;
	from?: string;
	to?: string;
	// When set, restricts results to entries the caller may read (project ACL).
	// Omitted for trusted internal callers; route handlers always pass it.
	access?: EntryAccessScope;
}

function workEntryConditions(query: WorkEntryFilter) {
	const conditions = [eq(workEntries.workspaceId, query.workspaceId)];
	if (query.projectId)
		conditions.push(eq(workEntries.projectId, query.projectId));
	if (query.userId) conditions.push(eq(workEntries.userId, query.userId));
	// tags is a JSON array column; match a single tag via json_each.
	if (query.tag)
		conditions.push(
			sql`exists (select 1 from json_each(${workEntries.tags}) where value = ${query.tag})`,
		);
	// Entries linked to at least one session of the agent — one the caller may
	// read, so the filter never reveals a link to a session they cannot see.
	if (query.agentId) {
		const sessionAccess = query.access
			? scopeCondition({
					kind: "workspace",
					workspaceId: query.workspaceId,
					access: query.access,
				})
			: undefined;
		conditions.push(
			sql`exists (select 1 from ${workEntryAgentEntries} inner join ${agentSessions} on ${agentSessions.id} = ${workEntryAgentEntries.agentSessionId} where ${workEntryAgentEntries.workEntryId} = ${workEntries.id} and ${agentSessions.agentId} = ${query.agentId}${sessionAccess ? sql` and ${sessionAccess}` : sql``})`,
		);
	}
	if (query.from) conditions.push(gte(workEntries.entryDate, query.from));
	if (query.to) conditions.push(lte(workEntries.entryDate, query.to));
	if (query.access) {
		const cond = entryAccessCondition(
			{
				workspaceId: workEntries.workspaceId,
				projectId: workEntries.projectId,
				self: workEntries.userId,
			},
			query.access,
			{ unassignedWorkspaceWide: true },
		);
		if (cond) conditions.push(cond);
	}
	return conditions;
}

/**
 * When an entry's work ended: its end time, or start + duration for an entry
 * with a start only. Null for an entry with no time.
 */
const effectiveEndTime = sql`coalesce(${workEntries.endedAt}, ${workEntries.startedAt} + ${workEntries.durationMinutes} * 60000)`;

export async function listWorkEntries(
	db: Database,
	query: WorkEntryFilter & {
		limit: number;
		offset: number;
	},
): Promise<WorkEntryRow[]> {
	const conditions = workEntryConditions(query);

	return db
		.select()
		.from(workEntries)
		.where(and(...conditions))
		.orderBy(
			desc(workEntries.entryDate),
			// Within a day, by when the work ended, latest first. Entries with no
			// time follow as one block.
			sql`${effectiveEndTime} desc nulls last`,
			desc(workEntries.createdAt),
			// A total order, so offset pages never repeat or skip an entry.
			desc(workEntries.id),
		)
		.limit(query.limit)
		.offset(query.offset);
}

const groupNames = {
	date: "date",
	project: "projectId",
	user: "userId",
	tag: "tag",
} as const satisfies Record<WorkEntryGroupKey, string>;

/**
 * Sums the minutes and counts the entries matching the same filters as
 * `listWorkEntries`, grouped by up to four keys (none: one group over
 * everything). Grouped by tag, an entry counts once in each of its tags'
 * groups, or in the `null` group when it has none. Groups are ordered by their
 * keys.
 */
export async function summarizeWorkEntries(
	db: Database,
	query: WorkEntryFilter,
	groupBy: WorkEntryGroupKey[],
): Promise<WorkEntrySummary> {
	const names = groupBy.map((key) => groupNames[key]);
	const keyList = sql.join(
		names.map((name) => sql.identifier(name)),
		sql`, `,
	);
	// One row per entry, or per entry and distinct tag: a tag listed twice on
	// an entry still counts the entry once.
	const tag = groupBy.includes("tag");
	const rowsInScope = sql`
		select distinct ${workEntries.id} as id, ${workEntries.entryDate} as date,
			${workEntries.projectId} as projectId, ${workEntries.userId} as userId,
			${workEntries.durationMinutes} as minutes${tag ? sql`, tag.value as tag` : sql``}
		from ${workEntries}${tag ? sql` left join json_each(${workEntries.tags}) as tag` : sql``}
		where ${and(...workEntryConditions(query))}`;
	const rows = await db.all<Record<string, string | number | null>>(sql`
		select ${names.length > 0 ? sql`${keyList}, ` : sql``}sum(minutes) as minutes, count(*) as entryCount
		from (${rowsInScope})
		${names.length > 0 ? sql`group by ${keyList} order by ${keyList}` : sql``}
	`);
	return {
		// Ungrouped, SQL answers an empty set with one all-zero row; drop it, as a
		// grouped query has no groups then.
		groups: rows
			.filter((row) => names.length > 0 || Number(row.entryCount) > 0)
			.map((row) => ({
				key: Object.fromEntries(
					names.map((name) => [name, row[name] ?? null]),
				) as WorkEntrySummary["groups"][number]["key"],
				minutes: Number(row.minutes ?? 0),
				entryCount: Number(row.entryCount),
			})),
	};
}

/**
 * Distinct tags used by entries in scope (workspace, optionally a project
 * and a member), sorted. Backs the tag filter dropdown, so options are complete regardless of
 * how many entry pages the client has loaded.
 */
export async function listWorkEntryTags(
	db: Database,
	query: {
		workspaceId: string;
		projectId?: string;
		userId?: string;
		access?: EntryAccessScope;
	},
): Promise<string[]> {
	const conditions = [eq(workEntries.workspaceId, query.workspaceId)];
	if (query.projectId)
		conditions.push(eq(workEntries.projectId, query.projectId));
	if (query.userId) conditions.push(eq(workEntries.userId, query.userId));
	if (query.access) {
		const cond = entryAccessCondition(
			{
				workspaceId: workEntries.workspaceId,
				projectId: workEntries.projectId,
				self: workEntries.userId,
			},
			query.access,
			{ unassignedWorkspaceWide: true },
		);
		if (cond) conditions.push(cond);
	}
	const rows = await db.all<{ value: string }>(sql`
		select distinct value
		from ${workEntries}, json_each(${workEntries.tags})
		where ${and(...conditions)}
		order by value
	`);
	return rows.map((row) => row.value);
}

/**
 * Fetches entries for a resolved report scope, in the order reports render
 * them; tags are filtered in core.
 */
export async function listWorkEntriesForReport(
	db: Database,
	query: {
		workspaceIds: string[];
		projectIds?: string[];
		userIds?: string[];
		from: string;
		to: string;
		access?: EntryAccessScope;
	},
): Promise<WorkEntryRow[]> {
	const conditions = [
		inArray(workEntries.workspaceId, query.workspaceIds),
		gte(workEntries.entryDate, query.from),
		lte(workEntries.entryDate, query.to),
	];
	if (query.projectIds?.length)
		conditions.push(inArray(workEntries.projectId, query.projectIds));
	if (query.userIds?.length)
		conditions.push(inArray(workEntries.userId, query.userIds));
	if (query.access) {
		const cond = entryAccessCondition(
			{
				workspaceId: workEntries.workspaceId,
				projectId: workEntries.projectId,
				self: workEntries.userId,
			},
			query.access,
			{ unassignedWorkspaceWide: true },
		);
		if (cond) conditions.push(cond);
	}

	return db
		.select()
		.from(workEntries)
		.where(and(...conditions))
		.orderBy(
			asc(workEntries.entryDate),
			// The rule of `listWorkEntries`, read oldest first like the days. Entries
			// with no time still come last.
			sql`${effectiveEndTime} asc nulls last`,
			asc(workEntries.createdAt),
			asc(workEntries.id),
		);
}

/**
 * Updates an entry and, for each list given in `links`, replaces that set of
 * links — all in one db.batch, so a failed link insert leaves the entry as it
 * was.
 */
export async function updateWorkEntry(
	db: Database,
	id: string,
	patch: WorkEntryPatch,
	links: WorkEntryLinks = {},
): Promise<WorkEntryRow | undefined> {
	const statements = [];
	if (links.agentSessionIds) {
		statements.push(
			db
				.delete(workEntryAgentEntries)
				.where(eq(workEntryAgentEntries.workEntryId, id)),
		);
	}
	if (links.githubRefs) {
		statements.push(
			db
				.delete(workEntryGithubLinks)
				.where(eq(workEntryGithubLinks.workEntryId, id)),
		);
	}
	statements.push(...workEntryLinkInserts(db, id, links));
	// An empty patch still bumps updatedAt, so a links-only edit shows as one.
	const [rows] = await db.batch([
		db
			.update(workEntries)
			.set(Object.keys(patch).length > 0 ? patch : { updatedAt: new Date() })
			.where(eq(workEntries.id, id))
			.returning(),
		...statements,
	]);
	return rows[0];
}

export async function deleteWorkEntry(db: Database, id: string): Promise<void> {
	await db.delete(workEntries).where(eq(workEntries.id, id));
}
