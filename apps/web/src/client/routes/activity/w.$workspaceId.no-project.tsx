import { createFileRoute } from "@tanstack/react-router";

import { ActivityProjectPage } from "@/components/agent-activity-scope";

export const Route = createFileRoute("/activity/w/$workspaceId/no-project")({
	component: function NoProjectActivity() {
		const { workspaceId } = Route.useParams();
		return <ActivityProjectPage workspaceId={workspaceId} projectId={null} />;
	},
});
