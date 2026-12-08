import { createFileRoute } from "@tanstack/react-router";

import { ActivityScopePage } from "@/components/agent-activity-scope";

export const Route = createFileRoute("/activity/agents/$agentId")({
	component: function AgentActivity() {
		const { agentId } = Route.useParams();
		return <ActivityScopePage scope={{ kind: "agent", agentId }} />;
	},
});
