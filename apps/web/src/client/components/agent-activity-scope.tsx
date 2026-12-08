import {
	type AgentActivityRow,
	type AgentActivitySessionsQueryData,
	type AgentSession,
	agentSessionTokenTotals,
	parseGithubRef,
	todayInTimezone,
} from "@spantail/core";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { BotIcon, NotebookPenIcon, ShapesIcon, XIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { AgentActivityPanel } from "@/components/agent-activity-panel";
import {
	ActivityBody,
	ActivityHeading,
	AgentCards,
	BotCards,
	ProjectCards,
	type ProjectFilter,
	useActivityPeriod,
	useAgentActivity,
	useDestinationName,
	WorkspaceCards,
} from "@/components/agent-activity-sections";
import { AgentTypeIcon } from "@/components/agent-icon";
import { AiAgentLabel, aiAgentName } from "@/components/ai-agent-label";
import { BotLabel } from "@/components/bot-label";
import { InfiniteSentinel } from "@/components/infinite-sentinel";
import { ProjectIcon } from "@/components/project-icon";
import { Button } from "@/components/ui/button";
import { WorkspaceAvatar } from "@/components/workspace-avatar";
import { useProjectsById } from "@/hooks/use-projects";
import { useUserTimezone } from "@/hooks/use-user-timezone";
import { api } from "@/lib/api";
import { useDocumentTitle } from "@/lib/document-title";
import { formatClock, formatCompactNumber, formatDay } from "@/lib/format";
import { useWorkspace } from "@/lib/workspace";

/** What a drill-down page of the Agent activity shell covers. */
export type ActivityScope =
	| { kind: "workspace"; workspaceId: string }
	| { kind: "other" }
	| { kind: "agent"; agentId: string }
	| { kind: "bot"; botName: string };

const PAGE_SIZE = 50;

function inScope(scope: ActivityScope, row: AgentActivityRow): boolean {
	switch (scope.kind) {
		case "workspace":
			return row.workspaceId === scope.workspaceId;
		case "other":
			return row.workspaceId === null;
		case "agent":
			return row.agentId === scope.agentId;
		case "bot":
			return row.botName === scope.botName;
	}
}

function sessionsQuery(
	scope: ActivityScope,
	project: ProjectFilter | undefined,
): Omit<AgentActivitySessionsQueryData, "from" | "to"> {
	switch (scope.kind) {
		case "workspace":
			return {
				workspaceId: scope.workspaceId,
				...(project === null
					? { noProject: true }
					: project
						? { projectId: project }
						: {}),
			};
		case "other":
			return { other: true };
		case "agent":
			return { agentId: scope.agentId };
		case "bot":
			return { botName: scope.botName };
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
	// The project filter of a workspace's page, dropped on leaving the workspace.
	const workspaceId = scope.kind === "workspace" ? scope.workspaceId : null;
	const [projectFilter, setProjectFilter] = useState<{
		workspaceId: string;
		project: ProjectFilter;
	} | null>(null);
	const project =
		projectFilter && projectFilter.workspaceId === workspaceId
			? projectFilter.project
			: undefined;
	const filterProject = (next: ProjectFilter | undefined) =>
		setProjectFilter(
			workspaceId && next !== undefined ? { workspaceId, project: next } : null,
		);
	const props = {
		rows: scoped,
		agents,
		range,
		chips:
			scope.kind === "workspace"
				? ("projects" as const)
				: scope.kind === "other"
					? ("none" as const)
					: ("destinations" as const),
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
					<ProjectCards
						{...props}
						workspaceId={scope.workspaceId}
						filter={project}
						onFilter={filterProject}
					/>
				)}
				{scope.kind !== "agent" && <AgentCards {...props} />}
				{scope.kind !== "bot" && <BotCards {...props} />}
				<SessionList
					scope={scope}
					project={project}
					onClearProject={() => filterProject(undefined)}
				/>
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
	const ownAgents = useQuery({
		queryKey: ["ai-agents"],
		queryFn: () => api.listAiAgents(),
		enabled: scope.kind === "agent",
	});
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
				text: agent ? aiAgentName(t, agent) : "",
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
function SessionList({
	scope,
	project,
	onClearProject,
}: {
	scope: ActivityScope;
	/** The project the list is filtered to (null: no project), if any. */
	project: ProjectFilter | undefined;
	onClearProject: () => void;
}) {
	const { t, i18n } = useTranslation();
	const timezone = useUserTimezone();
	const today = todayInTimezone(timezone);
	const { range } = useActivityPeriod();
	const destinationName = useDestinationName();
	const filter = {
		...sessionsQuery(scope, project),
		from: range.from,
		to: range.to,
	};
	const sessions = useInfiniteQuery({
		queryKey: ["agent-activity-sessions", filter, timezone],
		queryFn: ({ pageParam }) =>
			api.listAgentActivitySessions({
				...filter,
				limit: PAGE_SIZE,
				offset: pageParam,
			}),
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
	const unknown = t("agentSessions.unknown");
	const filteredProject = project ? projectById.get(project) : undefined;

	return (
		<section className="flex flex-col gap-3">
			<div className="flex min-w-0 flex-wrap items-center gap-2">
				<h2 className="font-heading text-base font-semibold tracking-tight">
					{t("agentActivity.sections.sessions")}
				</h2>
				{project !== undefined && (
					<span className="bg-muted flex min-w-0 items-center gap-1.5 rounded-md py-0.5 pr-0.5 pl-2 text-xs">
						{filteredProject && (
							<ProjectIcon project={filteredProject} size={12} />
						)}
						<span className="truncate">
							{project === null
								? t("agentSessions.detail.noProject")
								: (filteredProject?.name ?? "")}
						</span>
						<Button
							variant="ghost"
							size="icon"
							className="size-5"
							aria-label={t("agentActivity.clearProject")}
							onClick={onClearProject}
						>
							<XIcon className="size-3" />
						</Button>
					</span>
				)}
			</div>
			{sessions.isPending ? (
				<p className="text-muted-foreground p-4 text-center text-sm">
					{t("app.loading")}
				</p>
			) : list.length === 0 ? (
				<p className="text-muted-foreground py-8 text-center text-sm">
					{t("agentActivity.empty")}
				</p>
			) : (
				<ul className="flex flex-col">
					{list.map((session) => {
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
							<li key={session.id}>
								<button
									type="button"
									onClick={() => setViewingId(session.id)}
									data-active={session.id === viewingId ? "" : undefined}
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
											{scope.kind !== "other" && (
												<span className="text-foreground flex items-center gap-1.5">
													{project && (
														<ProjectIcon project={project} size={12} />
													)}
													{project?.name ??
														(scope.kind === "workspace"
															? t("agentSessions.detail.noProject")
															: destinationName(session.workspaceId))}
												</span>
											)}
											<span className="tabular-nums">
												{startedOn === today
													? formatClock(session.startedAt, timezone)
													: `${formatDay(startedOn, i18n.language, { now: today })} ${formatClock(session.startedAt, timezone)}`}
											</span>
											{session.agent && <AiAgentLabel agent={session.agent} />}
											{session.botName && (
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
													value: formatCompactNumber(totals.totalTokens),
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
				<AgentActivityPanel
					session={viewing}
					project={
						viewing.projectId ? projectById.get(viewing.projectId) : undefined
					}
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
