import { createFileRoute } from "@tanstack/react-router";

import { ActivityScopePage } from "@/components/agent-activity-scope";

export const Route = createFileRoute("/activity/bots/$botName")({
	component: function BotActivity() {
		const { botName } = Route.useParams();
		return <ActivityScopePage scope={{ kind: "bot", botName }} />;
	},
});
