import { createFileRoute } from "@tanstack/react-router";

import { ActivityProjectPage } from "@/components/agent-activity-scope";

export const Route = createFileRoute("/activity/w/$workspaceId/p/$projectId")({
	component: function ProjectActivity() {
		const { workspaceId, projectId } = Route.useParams();
		return (
			<ActivityProjectPage workspaceId={workspaceId} projectId={projectId} />
		);
	},
});
