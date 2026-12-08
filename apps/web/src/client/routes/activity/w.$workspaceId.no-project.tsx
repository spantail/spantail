import { createFileRoute } from "@tanstack/react-router";

import { ActivityScopePage } from "@/components/agent-activity-scope";

export const Route = createFileRoute("/activity/w/$workspaceId/no-project")({
	component: function NoProjectActivity() {
		const { workspaceId } = Route.useParams();
		return (
			<ActivityScopePage
				scope={{ kind: "project", workspaceId, projectId: null }}
			/>
		);
	},
});
