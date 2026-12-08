import { useQuery } from "@tanstack/react-query";
import {
	createFileRoute,
	Link,
	Outlet,
	redirect,
	useMatchRoute,
} from "@tanstack/react-router";
import { BotIcon, LayoutGridIcon, ShapesIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import {
	ActivityPeriodProvider,
	botNames,
	useAgentActivity,
} from "@/components/agent-activity-sections";
import { AiAgentLabel, aiAgentName } from "@/components/ai-agent-label";
import { AuthedRoot } from "@/components/authed-root";
import { NavInbox } from "@/components/nav-inbox";
import { NavUser } from "@/components/nav-user";
import { NavUserPages } from "@/components/nav-user-pages";
import { RailHeader } from "@/components/rail-header";
import {
	Sidebar,
	SidebarContent,
	SidebarGroup,
	SidebarGroupLabel,
	SidebarInset,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarProvider,
	SidebarRail,
	SidebarTrigger,
	useSidebar,
} from "@/components/ui/sidebar";
import { WorkspaceAvatar } from "@/components/workspace-avatar";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { useWorkspace } from "@/lib/workspace";

// Agent activity is user-scoped and spans workspaces, so it is a sibling shell
// to /reports and /messages rather than a workspace page: its own rail (the
// dashboard and a drill-down per workspace, Other, agent, and bot) with the
// rails' Close back to the workspace, and the header's user-scoped corner. Its own auth guard
// mirrors `_authed`.
export const Route = createFileRoute("/activity")({
	beforeLoad: async () => {
		const { data } = await authClient.getSession();
		if (!data) {
			throw redirect({ to: "/login" });
		}
		return { session: data };
	},
	component: ActivityLayout,
});

function ActivityLayout() {
	return (
		<AuthedRoot>
			{(me) => (
				<ActivityPeriodProvider>
					<SidebarProvider>
						<ActivitySidebar />
						<SidebarInset>
							<header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
								<SidebarTrigger className="-ml-1 md:hidden" />
								<div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
									<NavUserPages />
									<NavInbox />
									<NavUser user={me.user} />
								</div>
							</header>
							<main className="flex flex-1 flex-col">
								<div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-4 py-6 md:px-8 md:py-8">
									<Outlet />
								</div>
							</main>
						</SidebarInset>
					</SidebarProvider>
				</ActivityPeriodProvider>
			)}
		</AuthedRoot>
	);
}

/**
 * The shell's rail: the dashboard, then a drill-down per workspace the caller
 * is a member of (and Other), per agent of theirs, and per bot active in the
 * period (bots have no record of their own).
 */
function ActivitySidebar() {
	const { t, i18n } = useTranslation();
	const { setOpenMobile } = useSidebar();
	const matchRoute = useMatchRoute();
	const { workspaces } = useWorkspace();
	const { rows } = useAgentActivity();
	const agents = useQuery({
		queryKey: ["ai-agents"],
		queryFn: () => api.listAiAgents(),
	});
	const dismiss = () => setOpenMobile(false);
	const item = (
		key: string,
		active: boolean,
		label: string,
		link: React.ReactNode,
	) => (
		<SidebarMenuItem key={key}>
			<SidebarMenuButton
				asChild
				isActive={active}
				tooltip={label}
				className="h-9"
				onClick={dismiss}
			>
				{link}
			</SidebarMenuButton>
		</SidebarMenuItem>
	);
	const group = (label: string, children: React.ReactNode) => (
		<SidebarGroup>
			<SidebarGroupLabel className="text-[11px] tracking-wider uppercase">
				{label}
			</SidebarGroupLabel>
			<SidebarMenu>{children}</SidebarMenu>
		</SidebarGroup>
	);
	const bots = botNames(rows, i18n.language);

	return (
		<Sidebar collapsible="icon">
			<RailHeader
				title={t("agentActivity.title")}
				closeLabel={t("agentActivity.rail.close")}
			/>
			<SidebarContent>
				<SidebarGroup>
					<SidebarMenu>
						{item(
							"dashboard",
							Boolean(matchRoute({ to: "/activity" })),
							t("agentActivity.dashboard"),
							<Link to="/activity">
								<LayoutGridIcon />
								<span>{t("agentActivity.dashboard")}</span>
							</Link>,
						)}
					</SidebarMenu>
				</SidebarGroup>
				{group(t("agentActivity.sections.workspaces"), [
					...workspaces
						.filter((ws) => ws.role !== null && !ws.archivedAt)
						.map((ws) =>
							item(
								ws.id,
								Boolean(
									matchRoute({
										to: "/activity/w/$workspaceId",
										params: { workspaceId: ws.id },
									}),
								),
								ws.name,
								<Link
									to="/activity/w/$workspaceId"
									params={{ workspaceId: ws.id }}
								>
									<WorkspaceAvatar
										name={ws.name}
										logoUrl={ws.logoUrl}
										className="size-4 rounded text-[8px]"
									/>
									<span>{ws.name}</span>
								</Link>,
							),
						),
					item(
						"other",
						Boolean(matchRoute({ to: "/activity/other" })),
						t("agentActivity.other"),
						<Link to="/activity/other">
							<ShapesIcon />
							<span>{t("agentActivity.other")}</span>
						</Link>,
					),
				])}
				{(agents.data?.length ?? 0) > 0 &&
					group(
						t("agentActivity.sections.agents"),
						agents.data?.map((agent) =>
							item(
								agent.id,
								Boolean(
									matchRoute({
										to: "/activity/agents/$agentId",
										params: { agentId: agent.id },
									}),
								),
								aiAgentName(t, agent),
								<Link
									to="/activity/agents/$agentId"
									params={{ agentId: agent.id }}
								>
									<AiAgentLabel agent={agent} />
								</Link>,
							),
						),
					)}
				{bots.length > 0 &&
					group(
						t("agentActivity.sections.bots"),
						bots.map((name) =>
							item(
								name,
								Boolean(
									matchRoute({
										to: "/activity/bots/$botName",
										params: { botName: name },
									}),
								),
								name,
								<Link to="/activity/bots/$botName" params={{ botName: name }}>
									<BotIcon />
									<span>{name}</span>
								</Link>,
							),
						),
					)}
			</SidebarContent>
			<SidebarRail />
		</Sidebar>
	);
}
