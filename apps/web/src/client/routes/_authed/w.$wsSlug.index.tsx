import {
	aiAgentDisplayName,
	resolveDateRange,
	todayInTimezone,
} from "@spantail/core";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { SlidersHorizontalIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import {
	type DashboardPeriod,
	PeriodSelector,
	periodLabelKey,
} from "@/components/dashboard/period-selector";
import { EntryTimeline } from "@/components/entry-timeline";
import { FilterChip } from "@/components/filter-chip";
import { AgentTimeline } from "@/components/home/agent-timeline";
import { captureGuideUrl } from "@/components/home/capture-guide";
import { HomeCharts } from "@/components/home/home-charts";
import { HomeSummary } from "@/components/home/home-summary";
import { InfiniteSentinel } from "@/components/infinite-sentinel";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
	Popover,
	PopoverClose,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useWorkEntryLinks } from "@/hooks/use-activity-links";
import { useAiAgents } from "@/hooks/use-ai-agents";
import { useProjects } from "@/hooks/use-projects";
import { useUserTimezone } from "@/hooks/use-user-timezone";
import { api } from "@/lib/api";
import { useDocumentTitle } from "@/lib/document-title";
import { formatDateRange, formatDay } from "@/lib/format";
import { tokenViews } from "@/lib/session-summary";
import { workViews } from "@/lib/work-summary";
import { useWorkspace } from "@/lib/workspace";

const PAGE_SIZE = 50;
// Select value for "no filter".
const ALL = "all";

export const Route = createFileRoute("/_authed/w/$wsSlug/")({
	component: Home,
});

function Home() {
	const { t } = useTranslation();
	const { current } = useWorkspace();
	const { session } = Route.useRouteContext();

	useDocumentTitle(current ? `${t("nav.home")} | ${current.name}` : undefined);

	// The parent layout redirects when the slug has no matching workspace, so
	// `current` resolves to this workspace by the time Home renders.
	if (!current) return null;
	// Keyed by workspace so the period, view, and filters (a project belongs to
	// one workspace) start fresh when the user switches workspaces.
	return (
		<HomePage
			key={current.id}
			workspaceId={current.id}
			userId={session.user.id}
		/>
	);
}

/**
 * Home: the signed-in user's own work entries and agent activity in this
 * workspace (Other belongs to no workspace and is not shown here) — a summary,
 * the daily and per-project charts, and the timeline, which the project and
 * agent filters narrow. Tokens are shown per agent, never added up across
 * agents, and an unknown quantity is never shown as 0.
 */
function HomePage({
	workspaceId,
	userId,
}: {
	workspaceId: string;
	userId: string;
}) {
	const { t, i18n } = useTranslation();
	const navigate = useNavigate();
	const [period, setPeriod] = useState<DashboardPeriod>("last_30_days");
	const timezone = useUserTimezone();
	const today = todayInTimezone(timezone);
	const range = resolveDateRange(period, timezone);
	const periodLabel =
		typeof period === "string"
			? t(periodLabelKey(period))
			: formatDateRange(range.from, range.to, i18n.language, { now: today });
	const dateLabel = formatDay(today, i18n.language, {
		now: today,
		weekday: "long",
		month: "long",
	});
	const scope = { workspaceId, userId, from: range.from, to: range.to };
	const projects = useProjects();

	const work = useQuery({
		queryKey: ["work-entry-summary", workspaceId, scope],
		queryFn: () =>
			api.getWorkEntrySummary({ ...scope, groupBy: ["date", "project"] }),
		select: workViews,
	});
	const tokens = useQuery({
		queryKey: ["agent-session-summary", scope, timezone, "date,project"],
		queryFn: () =>
			api.getAgentSessionSummary({ ...scope, groupBy: ["date", "project"] }),
		select: tokenViews,
	});
	// An agent registers itself with its first session, so having any agent
	// means this user has connected a computer at some point.
	const agents = useAiAgents();
	const connected = (agents.data?.length ?? 0) > 0;

	const [viewChoice, setView] = useState<"entries" | "agents">("entries");
	// Never connected: work entries only, no Agents view.
	const view = connected ? viewChoice : "entries";
	const [projectId, setProjectId] = useState<string | null>(null);
	const [agentId, setAgentId] = useState<string | null>(null);

	return (
		<div className="flex flex-col gap-7">
			<div className="flex flex-wrap items-start justify-between gap-3">
				<div>
					<h1 className="font-heading text-xl font-semibold tracking-tight">
						{t("nav.home")}
					</h1>
					<p className="text-muted-foreground mt-0.5 text-sm">{dateLabel}</p>
				</div>
				<PeriodSelector value={period} onChange={setPeriod} />
			</div>

			<section className="flex flex-col gap-4">
				<h2 className="font-heading text-lg font-semibold">
					{t("home.summary.title")}
				</h2>
				{work.isError || tokens.isError || agents.isError ? (
					<p className="text-muted-foreground text-sm">{t("errors.generic")}</p>
				) : work.data && tokens.data && agents.data ? (
					<>
						<HomeSummary
							work={work.data}
							tokens={tokens.data}
							connected={connected}
							from={range.from}
							to={range.to}
						/>
						<HomeCharts
							work={work.data}
							tokens={tokens.data}
							projects={projects.data ?? []}
							from={range.from}
							to={range.to}
							periodLabel={periodLabel}
						/>
					</>
				) : (
					<>
						<Skeleton className="h-28" />
						<Skeleton className="h-52" />
					</>
				)}
			</section>

			<section className="flex flex-col gap-4 border-t pt-7">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div className="flex items-baseline gap-2">
						<h2 className="font-heading text-lg font-semibold">
							{t("timeline.title")}
						</h2>
						<span className="text-muted-foreground text-xs">{periodLabel}</span>
					</div>
					<div className="flex items-center gap-2">
						<TimelineFilter
							projectId={projectId}
							agentId={agentId}
							onProjectChange={setProjectId}
							onAgentChange={setAgentId}
						/>
						{connected && (
							<Tabs
								value={view}
								onValueChange={(value) =>
									setView(value as "entries" | "agents")
								}
							>
								<TabsList>
									<TabsTrigger value="entries">
										{t("home.timeline.entries")}
									</TabsTrigger>
									<TabsTrigger value="agents">
										{t("home.timeline.agents")}
									</TabsTrigger>
								</TabsList>
							</Tabs>
						)}
					</div>
				</div>
				{view === "entries" ? (
					<EntriesView
						filter={{
							...scope,
							projectId: projectId ?? undefined,
							agentId: agentId ?? undefined,
						}}
						filtered={projectId !== null || agentId !== null}
						onCreateReport={(date) =>
							// Hand off to the reports shell, which opens a seeded create
							// dialog (the default template, scoped to just this day + this
							// workspace) from the search params — see ReportDialogsProvider.
							// "all" lets createTargetForTab pick the default template.
							navigate({
								to: "/reports/$tab",
								params: { tab: "all" },
								search: {
									create: "all",
									from: date,
									to: date,
									ws: workspaceId,
								},
							})
						}
					/>
				) : (
					<AgentsView
						filter={{
							...scope,
							projectId: projectId ?? undefined,
							agentId: agentId ?? undefined,
						}}
						timezone={timezone}
					/>
				)}
			</section>
		</div>
	);
}

/** The timeline's project and agent filters, in a popover. */
function TimelineFilter({
	projectId,
	agentId,
	onProjectChange,
	onAgentChange,
}: {
	projectId: string | null;
	agentId: string | null;
	onProjectChange: (id: string | null) => void;
	onAgentChange: (id: string | null) => void;
}) {
	const { t } = useTranslation();
	const projects = useProjects();
	const projectOptions = projects.data ?? [];
	// The user's own agents (activity is always the user's own on Home).
	const agents = useAiAgents();
	const agentOptions = agents.data ?? [];
	const activeCount = (projectId ? 1 : 0) + (agentId ? 1 : 0);
	const projectName = (id: string) =>
		projectOptions.find((p) => p.id === id)?.name ?? id;
	const agent = agentOptions.find((a) => a.id === agentId);

	return (
		<>
			{projectId && (
				<FilterChip
					label={projectName(projectId)}
					removeLabel={t("reports.filter.remove")}
					onClear={() => onProjectChange(null)}
				/>
			)}
			{agentId && (
				<FilterChip
					label={agent ? aiAgentDisplayName(agent) : agentId}
					removeLabel={t("reports.filter.remove")}
					onClear={() => onAgentChange(null)}
				/>
			)}
			<Popover>
				<PopoverTrigger asChild>
					<Button variant={activeCount ? "secondary" : "outline"} size="sm">
						<SlidersHorizontalIcon />
						{t("reports.filterAction")}
						{activeCount > 0 && (
							<span className="bg-foreground text-background ml-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold tabular-nums">
								{activeCount}
							</span>
						)}
					</Button>
				</PopoverTrigger>
				<PopoverContent align="end" className="w-80">
					<div className="flex flex-col gap-3.5">
						<div className="flex flex-col gap-1.5">
							<Label className="text-xs">{t("home.filter.project")}</Label>
							<Select
								value={projectId ?? ALL}
								onValueChange={(v) => onProjectChange(v === ALL ? null : v)}
							>
								<SelectTrigger className="h-9 w-full">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value={ALL}>{t("home.filter.all")}</SelectItem>
									{projectOptions.map((project) => (
										<SelectItem key={project.id} value={project.id}>
											{project.name}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
						{/* Never connected: no agents to narrow by (as with the Agents tab). */}
						{agentOptions.length > 0 && (
							<div className="flex flex-col gap-1.5">
								<Label className="text-xs">{t("home.filter.agent")}</Label>
								<Select
									value={agentId ?? ALL}
									onValueChange={(v) => onAgentChange(v === ALL ? null : v)}
								>
									<SelectTrigger className="h-9 w-full">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value={ALL}>{t("home.filter.all")}</SelectItem>
										{agentOptions.map((option) => (
											<SelectItem key={option.id} value={option.id}>
												{aiAgentDisplayName(option)}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
						)}
					</div>
					<div className="mt-4 flex items-center justify-between">
						<Button
							variant="ghost"
							size="sm"
							className="text-muted-foreground h-8 px-2"
							disabled={!activeCount}
							onClick={() => {
								onProjectChange(null);
								onAgentChange(null);
							}}
						>
							{t("reports.filter.clear")}
						</Button>
						<PopoverClose asChild>
							<Button size="sm">{t("reports.filter.done")}</Button>
						</PopoverClose>
					</div>
				</PopoverContent>
			</Popover>
		</>
	);
}

interface TimelineFilterScope {
	workspaceId: string;
	userId: string;
	from: string;
	to: string;
	projectId?: string;
	agentId?: string;
}

/**
 * The user's work entries by day; narrowing by agent keeps the entries linked
 * to that agent's sessions. A day's heading starts its daily report.
 */
function EntriesView({
	filter,
	filtered,
	onCreateReport,
}: {
	filter: TimelineFilterScope;
	filtered: boolean;
	onCreateReport: (date: string) => void;
}) {
	const { t } = useTranslation();
	const projects = useProjects();
	const entries = useInfiniteQuery({
		queryKey: ["work-entries", filter.workspaceId, "timeline", filter],
		queryFn: ({ pageParam }) =>
			api.listWorkEntries({ ...filter, limit: PAGE_SIZE, offset: pageParam }),
		initialPageParam: 0,
		getNextPageParam: (lastPage, allPages) =>
			lastPage.length < PAGE_SIZE ? undefined : allPages.length * PAGE_SIZE,
	});
	const allEntries = entries.data?.pages.flat() ?? [];
	const links = useWorkEntryLinks(
		filter.workspaceId,
		allEntries.map((entry) => entry.id),
	);

	if (entries.isPending) {
		return (
			<p className="text-muted-foreground p-4 text-center text-sm">
				{t("app.loading")}
			</p>
		);
	}
	if (allEntries.length === 0) {
		return (
			<p className="text-muted-foreground p-8 text-center text-sm">
				{filtered ? t("home.timeline.noMatch") : t("home.timeline.noEntries")}
			</p>
		);
	}
	return (
		<>
			<EntryTimeline
				entries={allEntries}
				projects={projects.data ?? []}
				onLoadMore={() => {
					if (entries.hasNextPage && !entries.isFetchingNextPage)
						entries.fetchNextPage();
				}}
				onCreateReport={(day) => onCreateReport(day.date)}
				links={links}
			/>
			<InfiniteSentinel
				hasNextPage={Boolean(entries.hasNextPage)}
				isFetchingNextPage={entries.isFetchingNextPage}
				fetchNextPage={() => entries.fetchNextPage()}
			/>
		</>
	);
}

/** The user's agent activity, one column per agent. */
function AgentsView({
	filter,
	timezone,
}: {
	filter: TimelineFilterScope;
	timezone: string;
}) {
	const { t, i18n } = useTranslation();
	const projects = useProjects();
	const tokens = useQuery({
		queryKey: ["agent-session-summary", filter, timezone, "date,project"],
		queryFn: () =>
			api.getAgentSessionSummary({ ...filter, groupBy: ["date", "project"] }),
		select: tokenViews,
	});
	const { agentId, ...scope } = filter;

	if (tokens.isPending) {
		return (
			<p className="text-muted-foreground p-4 text-center text-sm">
				{t("app.loading")}
			</p>
		);
	}
	if (tokens.isError) {
		return (
			<p className="text-muted-foreground text-sm">{t("errors.generic")}</p>
		);
	}
	if (tokens.data.agents.length === 0) {
		return (
			<div className="flex flex-col items-center gap-2 p-8 text-center">
				<p className="text-muted-foreground text-sm">
					{agentId || filter.projectId
						? t("home.timeline.noMatch")
						: t("home.summary.noSessions")}
				</p>
				<a
					href={captureGuideUrl(i18n.language)}
					target="_blank"
					rel="noopener noreferrer"
					className="text-sm underline underline-offset-4"
				>
					{t("home.timeline.captureGuide")}
				</a>
			</div>
		);
	}
	return (
		<AgentTimeline
			scope={scope}
			agents={tokens.data.agents}
			projects={projects.data ?? []}
			timezone={timezone}
		/>
	);
}
