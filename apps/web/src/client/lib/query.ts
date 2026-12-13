import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient({
	defaultOptions: {
		queries: {
			staleTime: 30_000,
			retry: 1,
		},
	},
});

/**
 * Refreshes everything derived from a workspace's entries after a mutation:
 * timelines, project lists, stats, the tag filter catalog, and the links
 * between entries and agent activity (prefix-matched query keys).
 */
export function invalidateWorkEntryData(
	client: QueryClient,
	workspaceId: string,
): void {
	client.invalidateQueries({ queryKey: ["work-entries", workspaceId] });
	client.invalidateQueries({ queryKey: ["work-entry-summary", workspaceId] });
	client.invalidateQueries({ queryKey: ["work-entry-tags", workspaceId] });
	// Entries' links and the work time on linked agent-activity rows.
	client.invalidateQueries({ queryKey: ["work-entry-links", workspaceId] });
	client.invalidateQueries({ queryKey: ["agent-session-links", workspaceId] });
	client.invalidateQueries({
		queryKey: ["work-entry-agent-sessions", workspaceId],
	});
	client.invalidateQueries({
		queryKey: ["work-entry-github-refs", workspaceId],
	});
	// A project's issues and pull requests, and one open in its panel: keyed
	// by project, so refreshed by prefix.
	invalidateProjectGithub(client);
}

/** Refreshes the GitHub lists (project pages, Home) and issue panels. */
export function invalidateProjectGithub(client: QueryClient): void {
	client.invalidateQueries({ queryKey: ["project-github"] });
	client.invalidateQueries({ queryKey: ["workspace-github"] });
	client.invalidateQueries({ queryKey: ["project-github-item"] });
}

/**
 * Refreshes the mailbox after a change. Star/archive/trash move an item between
 * folders, so every folder list is invalidated (prefix match), along with the
 * sidebar counts, the header unread badge, and any open message detail (whose
 * toolbar reflects the same flags).
 */
export function invalidateMail(client: QueryClient): void {
	client.invalidateQueries({ queryKey: ["mail"] });
	client.invalidateQueries({ queryKey: ["mail-message"] });
	client.invalidateQueries({ queryKey: ["mail-counts"] });
	client.invalidateQueries({ queryKey: ["inbox-unread"] });
}

/**
 * Refreshes report listings after a create/delete: the paginated list, the
 * toolbar's walk, and its count (all under ["reports"]), plus the sidebar's in-use
 * template ids, which gate the archived-template tabs.
 */
export function invalidateReports(client: QueryClient): void {
	client.invalidateQueries({ queryKey: ["reports"] });
	client.invalidateQueries({ queryKey: ["report-template-ids"] });
}

/** Refreshes a content version's discussion (reactions + comments) after a
 * change. */
export function invalidateReportDiscussion(
	client: QueryClient,
	reportContentId: string,
): void {
	client.invalidateQueries({
		queryKey: ["report-discussion", reportContentId],
	});
}
