import {
	type AgentSessionLinks,
	MAX_LINK_LOOKUP_IDS,
	type WorkEntryLinks,
} from "@spantail/core";
import { useQueries } from "@tanstack/react-query";

import { api } from "@/lib/api";

function chunk(ids: string[]): string[][] {
	const out: string[][] = [];
	for (let i = 0; i < ids.length; i += MAX_LINK_LOOKUP_IDS)
		out.push(ids.slice(i, i + MAX_LINK_LOOKUP_IDS));
	return out;
}

/**
 * The links of a list's rows, read a page (at most `MAX_LINK_LOOKUP_IDS`) at
 * a time so loading the next page only reads its own rows. Rows still loading
 * are simply absent from the map.
 */
function useLinks<T>(
	key: string,
	workspaceId: string | null | undefined,
	ids: string[],
	fetch: (query: { workspaceId: string; ids: string[] }) => Promise<T[]>,
	idOf: (row: T) => string,
): Map<string, T> {
	return useQueries({
		queries: workspaceId
			? chunk(ids).map((page) => ({
					queryKey: [key, workspaceId, page],
					queryFn: () => fetch({ workspaceId, ids: page }),
				}))
			: [],
		combine: (results) =>
			new Map(
				results.flatMap((result) =>
					(result.data ?? []).map((row) => [idOf(row), row] as const),
				),
			),
	});
}

/** Work entries' GitHub issue and linked agent sessions, by entry id. */
export function useWorkEntryLinks(
	workspaceId: string | null | undefined,
	entryIds: string[],
): Map<string, WorkEntryLinks> {
	return useLinks(
		"work-entry-links",
		workspaceId,
		entryIds,
		(query) => api.listWorkEntryLinks(query),
		(row) => row.workEntryId,
	);
}

/** Agent sessions' linked work entries, by session id. */
export function useAgentSessionLinks(
	workspaceId: string | null | undefined,
	sessionIds: string[],
): Map<string, AgentSessionLinks> {
	return useLinks(
		"agent-session-links",
		workspaceId,
		sessionIds,
		(query) => api.listAgentSessionLinks(query),
		(row) => row.agentSessionId,
	);
}
