import type { Project } from "@spantail/core";
import { useQueries, useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api";
import { useWorkspace } from "@/lib/workspace";

/** Projects of the current workspace, deduped across sidebar/dialog/pages. */
export function useProjects() {
	const { current } = useWorkspace();
	const workspaceId = current?.id;
	return useQuery({
		queryKey: ["projects", workspaceId],
		queryFn: () => api.listProjects(workspaceId as string),
		enabled: Boolean(workspaceId),
	});
}

/** The projects of the given workspaces, by id. */
export function useProjectsById(workspaceIds: string[]): Map<string, Project> {
	const results = useQueries({
		queries: [...new Set(workspaceIds)].map((id) => ({
			queryKey: ["projects", id],
			queryFn: () => api.listProjects(id),
		})),
	});
	return new Map(
		results
			.flatMap((r) => r.data ?? [])
			.map((project) => [project.id, project]),
	);
}
