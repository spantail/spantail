import {
	type AgentSession,
	agentSessionTokenTotals,
	aiAgentDisplayName,
	headlineTokens,
	type ListAgentSessionsQueryData,
	parseGithubRef,
	todayInTimezone,
} from "@spantail/core";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { BotIcon, NotebookPenIcon, ShapesIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
	ActivityBody,
	ActivityHeading,
	AgentCards,
	BotCards,
	ProjectCards,
	useActivityPeriod,
	useAgentActivity,
	useDestinationName,
	WorkspaceCards,
} from "@/components/agent-activity-sections";
import { AgentTypeIcon } from "@/components/agent-icon";
import { AiAgentLabel } from "@/components/ai-agent-label";
import { BotLabel } from "@/components/bot-label";
import { DetailPanel } from "@/components/detail-panel";
import { InfiniteSentinel } from "@/components/infinite-sentinel";
import { ProjectIcon } from "@/components/project-icon";
import { WorkspaceAvatar } from "@/components/workspace-avatar";
import { useAiAgents } from "@/hooks/use-ai-agents";
import { useListKeyboardNav } from "@/hooks/use-list-keyboard-nav";
import { useProjectsById } from "@/hooks/use-projects";
import { useUserTimezone } from "@/hooks/use-user-timezone";
import { api } from "@/lib/api";
import { useDocumentTitle } from "@/lib/document-title";
import { formatClock, formatCompactNumber, formatDay } from "@/lib/format";
import type { AgentActivityRow } from "@/lib/session-summary";
import { useWorkspace } from "@/lib/workspace";

/** What a drill-down page of the Agent activity shell covers. */
export type ActivityScope =
	| { kind: "workspace"; workspaceId: string }
	// A project of a workspace, or its sessions without one (null).
	| { kind: "project"; workspaceId: string; projectId: string | null }
	| { kind: "other" }
	| { kind: "agent"; agentId: string }
	| { kind: "bot"; botName: string };

const PAGE_SIZE = 50;

function inScope(scope: ActivityScope, row: AgentActivityRow): boolean {
	switch (scope.kind) {
		case "workspace":
			return row.workspaceId === scope.workspaceId;
		case "project":
			return (
				row.workspaceId === scope.workspaceId &&
				row.projectId === scope.projectId
			);
		case "other":
			return row.workspaceId === null;
		case "agent":
			return row.agentId === scope.agentId;
		case "bot":
			return row.botName === scope.botName;
	}
}

/** The caller's own sessions behind a scope (`userId` narrows a workspace). */
function sessionsQuery(
	scope: ActivityScope,
	userId: string,
): Omit<ListAgentSessionsQueryData, "from" | "to"> {
	switch (scope.kind) {
		case "workspace":
			return { workspaceId: scope.workspaceId, userId };
		case "project":
			return {
				workspaceId: scope.workspaceId,
				userId,
				...(scope.projectId === null
					? { noProject: true }
					: { projectId: scope.projectId }),
			};
		case "other":
			return { destination: "other" };
		case "agent":
			return { scope: "mine", agentId: scope.agentId };
		case "bot":
			return { scope: "mine", botName: scope.botName };
	}
}

/**
 * A drill-down of the Agent activity shell: the cards for one workspace,
 * Other, agent, or bot — tokens per agent, never added up across agents —
 * and the caller's own sessions behind them, each opening a detail panel.
 */
export function ActivityScopePage({ scope }: { scope: ActivityScope }) {
	const { query, agents, rows, range } = useAgentActivity();
	const title = useScopeTitle(scope);
	useDocumentTitle(title.text);
	const scoped = rows.filter((row) => inScope(scope, row));
	const props = {
		rows: scoped,
		agents,
		range,
		chips:
			scope.kind === "workspace"
				? ("projects" as const)
				: scope.kind === "other" || scope.kind === "project"
					? ("none" as const)
					: ("destinations" as const),
		showAgent: scope.kind !== "agent",
	};
	return (
		<>
			<ActivityHeading title={title.node} />
			<ActivityBody query={query} empty={false}>
				{/* Workspace (or a workspace's projects), then agent, then bot, as
				    on the dashboard. */}
				{(scope.kind === "agent" || scope.kind === "bot") && (
					<WorkspaceCards {...props} />
				)}
				{scope.kind === "workspace" && (
					<ProjectCards {...props} workspaceId={scope.workspaceId} />
				)}
				{scope.kind !== "agent" && <AgentCards {...props} />}
				{scope.kind !== "bot" && <BotCards {...props} />}
				<SessionList scope={scope} />
			</ActivityBody>
		</>
	);
}

function useScopeTitle(scope: ActivityScope): {
	text: string;
	node: React.ReactNode;
} {
	const { t } = useTranslation();
	const { workspaces } = useWorkspace();
	const projectById = useProjectsById(
		scope.kind === "project" ? [scope.workspaceId] : [],
	);
	const ownAgents = useAiAgents();
	switch (scope.kind) {
		case "workspace": {
			const ws = workspaces.find((w) => w.id === scope.workspaceId);
			const name = ws?.name ?? "";
			return {
				text: name,
				node: (
					<>
						<WorkspaceAvatar
							name={name}
							logoUrl={ws?.logoUrl}
							className="size-6 rounded text-[11px]"
						/>
						<span className="truncate">{name}</span>
					</>
				),
			};
		}
		case "project": {
			const project =
				scope.projectId === null ? undefined : projectById.get(scope.projectId);
			const name =
				scope.projectId === null
					? t("agentSessions.detail.noProject")
					: (project?.name ?? "");
			return {
				text: name,
				node: (
					<>
						{project && <ProjectIcon project={project} size={20} />}
						<span className="truncate">{name}</span>
					</>
				),
			};
		}
		case "other":
			return {
				text: t("agentActivity.other"),
				node: (
					<>
						<ShapesIcon aria-hidden className="text-muted-foreground size-5" />
						{t("agentActivity.other")}
					</>
				),
			};
		case "agent": {
			const agent = ownAgents.data?.find((a) => a.id === scope.agentId);
			return {
				text: agent ? aiAgentDisplayName(agent) : "",
				node: agent ? <AiAgentLabel agent={agent} /> : null,
			};
		}
		case "bot":
			return {
				text: scope.botName,
				node: (
					<>
						<BotIcon aria-hidden className="text-muted-foreground size-5" />
						<span className="truncate">{scope.botName}</span>
					</>
				),
			};
	}
}

/**
 * The scope's sessions in the period, most recently active first, with the
 * detail panel of the one being viewed.
 */
function SessionList({ scope }: { scope: ActivityScope }) {
	const { t, i18n } = useTranslation();
	const timezone = useUserTimezone();
	const today = todayInTimezone(timezone);
	const { range } = useActivityPeriod();
	const destinationName = useDestinationName();
	const me = useQuery({ queryKey: ["me"], queryFn: () => api.me() });
	const filter = {
		...sessionsQuery(scope, me.data?.user.id ?? ""),
		from: range.from,
		to: range.to,
	};
	const sessions = useInfiniteQuery({
		queryKey: ["agent-sessions", "mine", filter, timezone],
		queryFn: ({ pageParam }) =>
			api.listAgentSessions({
				...filter,
				limit: PAGE_SIZE,
				offset: pageParam,
			}),
		enabled: Boolean(me.data),
		initialPageParam: 0,
		getNextPageParam: (lastPage, allPages) =>
			lastPage.length < PAGE_SIZE ? undefined : allPages.length * PAGE_SIZE,
	});
	const list = useMemo(
		() => sessions.data?.pages.flat() ?? [],
		[sessions.data?.pages],
	);
	const projectById = useProjectsById(
		list.flatMap((s) => (s.workspaceId ? [s.workspaceId] : [])),
	);
	const [viewingId, setViewingId] = useState<string | null>(null);
	const index = list.findIndex((s) => s.id === viewingId);
	const viewing = index >= 0 ? list[index] : undefined;
	// The panel's session drives the highlight while it is open; otherwise
	// j/k move a local highlight, as on the sessions page.
	const listRef = useRef<HTMLUListElement>(null);
	const [localActive, setLocalActive] = useState(-1);
	const panelDrivesList = index >= 0;
	const active = panelDrivesList ? index : localActive;
	useEffect(() => {
		if (panelDrivesList) setLocalActive(index);
	}, [panelDrivesList, index]);
	useListKeyboardNav({
		length: list.length,
		index: active,
		arrowKeys: panelDrivesList,
		onMove: (next) => {
			const session = list[next];
			if (!session) return;
			if (panelDrivesList) setViewingId(session.id);
			else setLocalActive(next);
		},
		onOpen: () => {
			const session = list[active];
			if (session) setViewingId(session.id);
		},
		onReachEnd: () => {
			if (sessions.hasNextPage && !sessions.isFetchingNextPage)
				sessions.fetchNextPage();
		},
		containerRef: listRef,
	});
	const unknown = t("agentSessions.unknown");

	return (
		<section className="flex flex-col gap-3">
			<h2 className="font-heading text-base font-semibold tracking-tight">
				{t("agentActivity.sections.sessions")}
			</h2>
			{sessions.isPending ? (
				<p className="text-muted-foreground p-4 text-center text-sm">
					{t("app.loading")}
				</p>
			) : list.length === 0 ? (
				<p className="text-muted-foreground py-8 text-center text-sm">
					{t("home.summary.noSessions")}
				</p>
			) : (
				<ul ref={listRef} className="flex flex-col">
					{list.map((session, i) => {
						const project = session.projectId
							? projectById.get(session.projectId)
							: undefined;
						const totals = agentSessionTokenTotals(session.usage);
						const ref = sessionRef(session);
						const startedOn = todayInTimezone(
							timezone,
							new Date(session.startedAt),
						);
						return (
							<li key={session.id} data-nav-index={i}>
								<button
									type="button"
									onClick={() => setViewingId(session.id)}
									data-active={active === i ? "" : undefined}
									className="hover:bg-muted/60 data-[active]:bg-muted flex w-full items-start gap-3 rounded-lg px-2 py-2.5 text-left"
								>
									<AgentTypeIcon
										type={session.product}
										className="text-muted-foreground mt-0.5 size-4 shrink-0"
									/>
									<span className="flex min-w-0 flex-1 flex-col gap-1">
										<span
											className={
												session.title
													? "truncate text-sm"
													: "text-muted-foreground truncate text-sm"
											}
										>
											{session.title ?? t("agentSessions.untitled")}
										</span>
										<span className="text-muted-foreground flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs">
											{/* Pages spanning workspaces (an agent's, a bot's) name
											    the workspace first, as the design does. */}
											{(scope.kind === "agent" || scope.kind === "bot") && (
												<span className="font-medium">
													{destinationName(session.workspaceId)}
												</span>
											)}
											{/* A session in Other, and a project's page, have no
											    project to name. */}
											{session.workspaceId !== null &&
												scope.kind !== "project" && (
													<span className="text-foreground flex items-center gap-1.5">
														{project && (
															<ProjectIcon project={project} size={12} />
														)}
														{project?.name ??
															t("agentSessions.detail.noProject")}
													</span>
												)}
											<span className="tabular-nums">
												{startedOn === today
													? formatClock(session.startedAt, timezone)
													: `${formatDay(startedOn, i18n.language, { now: today })} ${formatClock(session.startedAt, timezone)}`}
											</span>
											{/* An agent's page would only repeat its agent. */}
											{session.agent && scope.kind !== "agent" && (
												<AiAgentLabel agent={session.agent} />
											)}
											{/* Nor would a bot's page its bot. */}
											{session.botName && scope.kind !== "bot" && (
												<BotLabel
													name={session.botName}
													className="bg-background rounded border px-1.5 py-0.5"
												/>
											)}
											{ref && <span className="font-mono">{ref}</span>}
											{session.hasWorkEntry && (
												<span className="flex items-center gap-1">
													<NotebookPenIcon aria-hidden className="size-3" />
													{t("agentActivity.hasWorkEntry")}
												</span>
											)}
										</span>
									</span>
									<span className="text-muted-foreground shrink-0 text-xs tabular-nums">
										{totals
											? t("agentActivity.tokensShort", {
													value: formatCompactNumber(headlineTokens(totals)),
												})
											: unknown}
									</span>
								</button>
							</li>
						);
					})}
				</ul>
			)}
			<InfiniteSentinel
				hasNextPage={Boolean(sessions.hasNextPage)}
				isFetchingNextPage={sessions.isFetchingNextPage}
				fetchNextPage={sessions.fetchNextPage}
			/>
			{viewing && (
				<DetailPanel
					item={{ kind: "session", session: viewing }}
					index={index}
					total={list.length}
					onPrev={
						index > 0
							? () => setViewingId(list[index - 1]?.id ?? null)
							: undefined
					}
					onNext={
						index < list.length - 1
							? () => setViewingId(list[index + 1]?.id ?? null)
							: undefined
					}
					onClose={() => setViewingId(null)}
				/>
			)}
		</section>
	);
}

/** A pull request (or issue) number the session references, else its branch. */
function sessionRef(session: AgentSession): string | null {
	for (const ref of session.refs ?? []) {
		const parsed = parseGithubRef(ref);
		if (parsed) return `#${parsed.number}`;
	}
	return session.branches?.[0] ?? null;
}
