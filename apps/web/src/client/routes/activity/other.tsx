import { createFileRoute } from "@tanstack/react-router";

import { ActivityScopePage } from "@/components/agent-activity-scope";

export const Route = createFileRoute("/activity/other")({
	component: () => <ActivityScopePage scope={{ kind: "other" }} />,
});
