import { aiAgentDisplayName } from "@spantail/core";
import { useQuery } from "@tanstack/react-query";
import {
	createFileRoute,
	Link,
	Outlet,
	redirect,
	useMatchRoute,
	useParams,
} from "@tanstack/react-router";
import {
	BotIcon,
	ChevronRightIcon,
	LayoutGridIcon,
	ShapesIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import {
	ActivityPeriodProvider,
	botNames,
	useAgentActivity,
} from "@/components/agent-activity-sections";
import { AiAgentLabel } from "@/components/ai-agent-label";
import { AuthedRoot } from "@/components/authed-root";
import { NavInbox } from "@/components/nav-inbox";
import { NavUser } from "@/components/nav-user";
import { NavUserPages } from "@/components/nav-user-pages";
import { ProjectIcon } from "@/components/project-icon";
import { RailHeader } from "@/components/rail-header";
import {
	Sidebar,
	SidebarContent,
	SidebarGroup,
	SidebarGroupLabel,
	SidebarInset,
	SidebarMenu,
	SidebarMenuAction,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarMenuSub,
	SidebarMenuSubButton,
	SidebarMenuSubItem,
	SidebarProvider,
	SidebarRail,
	SidebarTrigger,
	useSidebar,
} from "@/components/ui/sidebar";
import { WorkspaceAvatar } from "@/components/workspace-avatar";
import { useAiAgents } from "@/hooks/use-ai-agents";
import { useProjectsById } from "@/hooks/use-projects";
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
 * is a member of (with the projects active in the period under it) and
 * Other, per agent of theirs, and per bot active in the period (bots have no
 * record of their own).
 */
function ActivitySidebar() {
	const { t, i18n } = useTranslation();
	const { setOpenMobile } = useSidebar();
	const matchRoute = useMatchRoute();
	const { workspaces } = useWorkspace();
	const { rows } = useAgentActivity();
	const agents = useAiAgents();
	const dismiss = () => setOpenMobile(false);
	const item = (
		key: string,
		active: boolean,
		label: string,
		link: React.ReactNode,
		action?: React.ReactNode,
		sub?: React.ReactNode,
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
			{action}
			{sub}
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
	// The project or bot page being viewed stays in the rail even when the
	// period has no activity in it.
	const viewing = useParams({ strict: false }) as {
		workspaceId?: string;
		projectId?: string;
		botName?: string;
	};
	const activeBots = botNames(rows, i18n.language);
	const bots =
		viewing.botName && !activeBots.includes(viewing.botName)
			? [...activeBots, viewing.botName].sort((a, b) =>
					a.localeCompare(b, i18n.language),
				)
			: activeBots;
	const onNoProject = Boolean(
		viewing.workspaceId &&
			matchRoute({
				to: "/activity/w/$workspaceId/no-project",
				params: { workspaceId: viewing.workspaceId },
			}),
	);
	const projectById = useProjectsById([
		...rows.flatMap((row) => (row.workspaceId ? [row.workspaceId] : [])),
		...(viewing.workspaceId ? [viewing.workspaceId] : []),
	]);
	// A workspace's projects active in the period, in its project order, then
	// "No project" when some sessions have none.
	const activeProjects = (workspaceId: string) => {
		const wsRows = rows.filter((row) => row.workspaceId === workspaceId);
		const ids = new Set(wsRows.map((row) => row.projectId));
		if (viewing.workspaceId === workspaceId) {
			if (viewing.projectId) ids.add(viewing.projectId);
			if (onNoProject) ids.add(null);
		}
		return {
			projects: [...projectById.values()].filter(
				(p) => p.workspaceId === workspaceId && ids.has(p.id),
			),
			noProject: ids.has(null),
		};
	};
	// Workspaces show their projects while the page is the workspace or one of
	// its projects; the disclosure toggle opens or closes one by hand until the
	// next visit to that workspace.
	const onWorkspace = (workspaceId: string) =>
		Boolean(
			matchRoute({
				to: "/activity/w/$workspaceId",
				params: { workspaceId },
				fuzzy: true,
			}),
		);
	const [toggled, setToggled] = useState<Record<string, boolean>>({});
	const currentWorkspaceId = workspaces.find((ws) => onWorkspace(ws.id))?.id;
	useEffect(() => {
		if (!currentWorkspaceId) return;
		setToggled(({ [currentWorkspaceId]: _, ...rest }) => rest);
	}, [currentWorkspaceId]);
	const isOpen = (workspaceId: string) =>
		toggled[workspaceId] ?? onWorkspace(workspaceId);
	const subItem = (key: string, active: boolean, link: React.ReactNode) => (
		<SidebarMenuSubItem key={key}>
			<SidebarMenuSubButton asChild isActive={active} onClick={dismiss}>
				{link}
			</SidebarMenuSubButton>
		</SidebarMenuSubItem>
	);
	const projectsOf = (workspaceId: string) => {
		const { projects, noProject } = activeProjects(workspaceId);
		if (projects.length === 0 && !noProject) return null;
		return (
			<SidebarMenuSub>
				{projects.map((project) =>
					subItem(
						project.id,
						Boolean(
							matchRoute({
								to: "/activity/w/$workspaceId/p/$projectId",
								params: { workspaceId, projectId: project.id },
							}),
						),
						<Link
							to="/activity/w/$workspaceId/p/$projectId"
							params={{ workspaceId, projectId: project.id }}
						>
							<ProjectIcon project={project} size={14} />
							<span>{project.name}</span>
						</Link>,
					),
				)}
				{noProject &&
					subItem(
						"no-project",
						Boolean(
							matchRoute({
								to: "/activity/w/$workspaceId/no-project",
								params: { workspaceId },
							}),
						),
						<Link
							to="/activity/w/$workspaceId/no-project"
							params={{ workspaceId }}
						>
							<span>{t("agentSessions.detail.noProject")}</span>
						</Link>,
					)}
			</SidebarMenuSub>
		);
	};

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
				{/* No workspaces before the caller's first agent: the dashboard is
				    the way in. */}
				{agents.data?.length !== 0 &&
					group(t("agentActivity.sections.workspaces"), [
						...workspaces
							.filter((ws) => ws.role !== null && !ws.archivedAt)
							.map((ws) => {
								const projects = projectsOf(ws.id);
								const open = isOpen(ws.id);
								return item(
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
									projects && (
										<SidebarMenuAction
											aria-expanded={open}
											aria-label={t(
												open
													? "agentActivity.rail.hideProjects"
													: "agentActivity.rail.showProjects",
												{ name: ws.name },
											)}
											onClick={() =>
												setToggled((prev) => ({ ...prev, [ws.id]: !open }))
											}
											className="top-2"
										>
											<ChevronRightIcon
												className={
													open
														? "rotate-90 transition-transform"
														: "transition-transform"
												}
											/>
										</SidebarMenuAction>
									),
									open && projects,
								);
							}),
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
								aiAgentDisplayName(agent),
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
