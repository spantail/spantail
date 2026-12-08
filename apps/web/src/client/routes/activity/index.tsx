import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import {
	ActivityBody,
	ActivityFirstRun,
	ActivityHeading,
	AgentCards,
	BotCards,
	useAgentActivity,
	WorkspaceCards,
} from "@/components/agent-activity-sections";
import { useAiAgents } from "@/hooks/use-ai-agents";
import { useDocumentTitle } from "@/lib/document-title";

export const Route = createFileRoute("/activity/")({
	component: AgentActivityDashboard,
});

/**
 * The caller's own agent activity across their workspaces and Other: tokens
 * per workspace, per agent, and per bot, each shown per agent and never added
 * up across agents. Session counts are not shown.
 */
function AgentActivityDashboard() {
	const { t } = useTranslation();
	useDocumentTitle(t("agentActivity.title"));
	const { query, agents, rows, range } = useAgentActivity();
	// Before the caller's first agent there is no period to pick.
	const connected = useAiAgents().data?.length !== 0;
	const props = { rows, agents, range };
	return (
		<>
			<ActivityHeading
				title={t("agentActivity.dashboard")}
				period={connected}
			/>
			<ActivityBody
				query={query}
				empty={rows.length === 0}
				firstRun={<ActivityFirstRun />}
			>
				<WorkspaceCards {...props} />
				<AgentCards {...props} />
				<BotCards {...props} />
			</ActivityBody>
		</>
	);
}
