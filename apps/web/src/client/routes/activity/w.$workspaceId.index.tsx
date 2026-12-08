import { createFileRoute } from "@tanstack/react-router";

import { ActivityScopePage } from "@/components/agent-activity-scope";

export const Route = createFileRoute("/activity/w/$workspaceId/")({
	component: function WorkspaceActivity() {
		const { workspaceId } = Route.useParams();
		return <ActivityScopePage scope={{ kind: "workspace", workspaceId }} />;
	},
});
