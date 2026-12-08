import { createFileRoute } from "@tanstack/react-router";

import { ActivityScopePage } from "@/components/agent-activity-scope";

export const Route = createFileRoute("/activity/w/$workspaceId/p/$projectId")({
	component: function ProjectActivity() {
		const { workspaceId, projectId } = Route.useParams();
		return (
			<ActivityScopePage scope={{ kind: "project", workspaceId, projectId }} />
		);
	},
});
