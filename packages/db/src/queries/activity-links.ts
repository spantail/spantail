import { and, desc, eq, getTableColumns, inArray } from "drizzle-orm";

import type { Database } from "../index";
import { agentSessions, workEntryAgentEntries } from "../schema/agent-sessions";
import { workEntries } from "../schema/domain";
import { workEntryGithubRefs } from "../schema/github";
import { type AgentSessionRow, scopeCondition } from "./agent-sessions";
import { type EntryAccessScope, entryAccessCondition } from "./entry-access";
import type { WorkEntryRow } from "./work-entries";

/**
 * Batch link reads for list rows (docs/data-model.md: work entries and agent
 * sessions link many-to-many). Both sides are filtered by the caller's access
 * in the workspace, so a link never shows more than the caller could already
 * read. Callers bound `ids` to a list page (well under D1's 100-parameter cap).
 */

const entryAccess = (access: EntryAccessScope) =>
	entryAccessCondition(
		{
			workspaceId: workEntries.workspaceId,
			projectId: workEntries.projectId,
			self: workEntries.userId,
		},
		access,
		{ unassignedWorkspaceWide: true },
	);

const sessionAccess = (workspaceId: string, access: EntryAccessScope) =>
	scopeCondition({ kind: "workspace", workspaceId, access });

/**
 * For each readable work entry among `ids`: the GitHub issue it was logged
 * against, if any, and its readable linked sessions, most recent first.
 */
export async function listWorkEntryLinks(
	db: Database,
	{
		workspaceId,
		access,
		ids,
	}: { workspaceId: string; access: EntryAccessScope; ids: string[] },
): Promise<
	Array<{
		workEntryId: string;
		githubRef: { repoFullName: string; issueNumber: number } | null;
		agentSessions: AgentSessionRow[];
	}>
> {
	const readable = await db
		.select({ id: workEntries.id })
		.from(workEntries)
		.where(
			and(
				eq(workEntries.workspaceId, workspaceId),
				inArray(workEntries.id, ids),
				entryAccess(access),
			),
		);
	const entryIds = readable.map((row) => row.id);
	if (entryIds.length === 0) return [];
	const [refs, sessions] = await Promise.all([
		db
			.select({
				workEntryId: workEntryGithubRefs.workEntryId,
				repoFullName: workEntryGithubRefs.repoFullName,
				issueNumber: workEntryGithubRefs.issueNumber,
			})
			.from(workEntryGithubRefs)
			.where(inArray(workEntryGithubRefs.workEntryId, entryIds)),
		db
			.select({
				workEntryId: workEntryAgentEntries.workEntryId,
				session: getTableColumns(agentSessions),
			})
			.from(workEntryAgentEntries)
			.innerJoin(
				agentSessions,
				eq(agentSessions.id, workEntryAgentEntries.agentSessionId),
			)
			.where(
				and(
					inArray(workEntryAgentEntries.workEntryId, entryIds),
					sessionAccess(workspaceId, access),
				),
			)
			.orderBy(desc(agentSessions.startedAt), desc(agentSessions.id)),
	]);
	const refById = new Map(refs.map((ref) => [ref.workEntryId, ref]));
	return entryIds.map((workEntryId) => {
		const ref = refById.get(workEntryId);
		return {
			workEntryId,
			githubRef: ref
				? { repoFullName: ref.repoFullName, issueNumber: ref.issueNumber }
				: null,
			agentSessions: sessions
				.filter((row) => row.workEntryId === workEntryId)
				.map((row) => row.session),
		};
	});
}

/**
 * For each readable agent session among `ids`: its readable linked work
 * entries, newest first.
 */
export async function listAgentSessionLinks(
	db: Database,
	{
		workspaceId,
		access,
		ids,
	}: { workspaceId: string; access: EntryAccessScope; ids: string[] },
): Promise<Array<{ agentSessionId: string; workEntries: WorkEntryRow[] }>> {
	const readable = await db
		.select({ id: agentSessions.id })
		.from(agentSessions)
		.where(
			and(inArray(agentSessions.id, ids), sessionAccess(workspaceId, access)),
		);
	const sessionIds = readable.map((row) => row.id);
	if (sessionIds.length === 0) return [];
	const entries = await db
		.select({
			agentSessionId: workEntryAgentEntries.agentSessionId,
			entry: getTableColumns(workEntries),
		})
		.from(workEntryAgentEntries)
		.innerJoin(
			workEntries,
			eq(workEntries.id, workEntryAgentEntries.workEntryId),
		)
		.where(
			and(
				inArray(workEntryAgentEntries.agentSessionId, sessionIds),
				eq(workEntries.workspaceId, workspaceId),
				entryAccess(access),
			),
		)
		.orderBy(desc(workEntries.entryDate), desc(workEntries.createdAt));
	return sessionIds.map((agentSessionId) => ({
		agentSessionId,
		workEntries: entries
			.filter((row) => row.agentSessionId === agentSessionId)
			.map((row) => row.entry),
	}));
}
