import {
	aiAgentDisplayName,
	type ProjectGithubItem,
	resolveDateRange,
	todayInTimezone,
} from "@spantail/core";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { SlidersHorizontalIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import {
	type DashboardPeriod,
	PeriodSelector,
	periodLabelKey,
} from "@/components/dashboard/period-selector";
import { DetailPanel } from "@/components/detail-panel";
import { useEntryDialog } from "@/components/entry-dialog";
import { EntryTimeline } from "@/components/entry-timeline";
import { FilterChip } from "@/components/filter-chip";
import { AgentTimeline } from "@/components/home/agent-timeline";
import { captureGuideUrl } from "@/components/home/capture-guide";
import { HomeCharts } from "@/components/home/home-charts";
import { HomeSummary } from "@/components/home/home-summary";
import { InfiniteSentinel } from "@/components/infinite-sentinel";
import { GithubTable } from "@/components/project/github-tab";
import { PROJECT_TITLE_HEIGHT } from "@/components/project/member-days";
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
import { useWorkEntryLinks } from "@/hooks/use-activity-links";
import { useAiAgents } from "@/hooks/use-ai-agents";
import { useListKeyboardNav } from "@/hooks/use-list-keyboard-nav";
import { useProjects } from "@/hooks/use-projects";
import { useUserTimezone } from "@/hooks/use-user-timezone";
import { api } from "@/lib/api";
import { useDocumentTitle } from "@/lib/document-title";
import { formatDateRange, formatDay } from "@/lib/format";
import { tokenViews } from "@/lib/session-summary";
import { cn } from "@/lib/utils";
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

	const { closeView } = useEntryDialog();
	const [tab, setTab] = useState<HomeTab>("entries");
	// The filters narrow the tabs only, never the summary. The project carries
	// over between tabs; the tag and the agent belong to one tab each.
	const [projectId, setProjectId] = useState<string | null>(null);
	const [tag, setTag] = useState<string | null>(null);
	const [agentId, setAgentId] = useState<string | null>(null);
	const filter: TimelineFilterScope = {
		...scope,
		projectId: projectId ?? undefined,
	};
	const counts = useTabCounts(filter, { tag, agentId }, timezone);

	// The title row pins at the top once scrolled past (a sentinel above it),
	// as on the project page.
	const sentinel = useRef<HTMLDivElement>(null);
	const [stuck, setStuck] = useState(false);
	useEffect(() => {
		const el = sentinel.current;
		if (!el) return;
		const observer = new IntersectionObserver(([e]) =>
			setStuck(!e?.isIntersecting),
		);
		observer.observe(el);
		return () => observer.disconnect();
	}, []);

	return (
		<div className="flex flex-col gap-7">
			<div ref={sentinel} aria-hidden className="-mb-7 h-0" />
			<div
				className={cn(
					"bg-background sticky top-0 z-20 -mx-4 flex justify-between gap-3 px-4 md:-mx-8 md:px-8",
					stuck ? "items-center border-b" : "flex-wrap items-start",
				)}
				style={stuck ? { height: PROJECT_TITLE_HEIGHT } : undefined}
			>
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

			<section className="flex flex-col gap-3">
				<div
					className="bg-background sticky z-[15] -mx-4 flex h-11 items-end gap-1 border-b px-4 md:-mx-8 md:px-8"
					style={{ top: PROJECT_TITLE_HEIGHT }}
				>
					<div role="tablist" className="flex items-end gap-1">
						{HOME_TABS.map((key) => (
							<button
								key={key}
								type="button"
								role="tab"
								aria-selected={tab === key}
								onClick={() => {
									if (key === tab) return;
									// The entry panel belongs to the work entries tab.
									closeView();
									setTab(key);
									setTag(null);
									setAgentId(null);
								}}
								className={cn(
									"-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium transition-colors",
									tab === key
										? "border-foreground text-foreground"
										: "text-muted-foreground hover:text-foreground border-transparent",
								)}
							>
								{t(`home.timeline.${key}`)}
								{counts[key] !== undefined && (
									<span className="bg-muted text-muted-foreground flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold tabular-nums">
										{counts[key]}
									</span>
								)}
							</button>
						))}
					</div>
					<div className="ml-auto flex items-center gap-2 self-center">
						<TimelineFilter
							workspaceId={workspaceId}
							userId={userId}
							tab={tab}
							projectId={projectId}
							tag={tag}
							agentId={agentId}
							onProjectChange={setProjectId}
							onTagChange={setTag}
							onAgentChange={setAgentId}
						/>
					</div>
				</div>
				{tab === "entries" ? (
					<EntriesView
						filter={{ ...filter, tag: tag ?? undefined }}
						filtered={projectId !== null || tag !== null}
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
				) : tab === "sessions" ? (
					<SessionsView
						filter={{ ...filter, agentId: agentId ?? undefined }}
						timezone={timezone}
					/>
				) : (
					<GithubView
						filter={filter}
						timezone={timezone}
						filtered={projectId !== null}
					/>
				)}
			</section>
		</div>
	);
}

const HOME_TABS = ["entries", "sessions", "github"] as const;
type HomeTab = (typeof HOME_TABS)[number];

/** The GitHub tab's rows (the whole list, unpaged). */
function githubItemsQuery(filter: TimelineFilterScope, timezone: string) {
	const { workspaceId, ...query } = filter;
	return {
		// Sessions fall on days in the viewer's timezone.
		queryKey: ["workspace-github", workspaceId, query, timezone],
		queryFn: () => api.listWorkspaceGithubItems(workspaceId, query),
	};
}

/**
 * How many rows each tab lists, under the same period and filters as the
 * tab's own list (the tag and the agent are set only on their own tab):
 * entries and sessions from the summaries, GitHub from its unpaged list.
 * Undefined while loading.
 */
function useTabCounts(
	filter: TimelineFilterScope,
	{ tag, agentId }: { tag: string | null; agentId: string | null },
	timezone: string,
): Record<HomeTab, number | undefined> {
	const entryFilter = { ...filter, tag: tag ?? undefined };
	const entries = useQuery({
		queryKey: ["work-entry-summary", filter.workspaceId, entryFilter],
		// The summary card's query (same key and grouping) when nothing
		// narrows the tab, so the two share one cached response.
		queryFn: () =>
			api.getWorkEntrySummary({ ...entryFilter, groupBy: ["date", "project"] }),
		select: (s) => s.groups.reduce((n, g) => n + g.entryCount, 0),
	});
	const sessionFilter = { ...filter, agentId: agentId ?? undefined };
	const sessions = useQuery({
		queryKey: ["agent-session-summary", sessionFilter, timezone, "agent"],
		queryFn: () =>
			api.getAgentSessionSummary({ ...sessionFilter, groupBy: ["agent"] }),
		// The tab shows one column per agent, so a session not yet tied to an
		// agent is not listed.
		select: (s) =>
			s.groups.reduce((n, g) => (g.key.agentId ? n + g.sessionCount : n), 0),
	});
	const github = useQuery({
		...githubItemsQuery(filter, timezone),
		select: (rows) => rows.length,
	});
	return {
		entries: entries.data,
		sessions: sessions.data,
		github: github.data,
	};
}

/**
 * A tab's filters, in a popover: the project on every tab, plus the tag on
 * work entries and the agent on sessions.
 */
function TimelineFilter({
	workspaceId,
	userId,
	tab,
	projectId,
	tag,
	agentId,
	onProjectChange,
	onTagChange,
	onAgentChange,
}: {
	workspaceId: string;
	userId: string;
	tab: HomeTab;
	projectId: string | null;
	tag: string | null;
	agentId: string | null;
	onProjectChange: (id: string | null) => void;
	onTagChange: (tag: string | null) => void;
	onAgentChange: (id: string | null) => void;
}) {
	const { t } = useTranslation();
	const projects = useProjects();
	const projectOptions = projects.data ?? [];
	// The user's own tags in the workspace (and the project, when picked).
	const tags = useQuery({
		queryKey: ["work-entry-tags", workspaceId, { userId, projectId }],
		queryFn: () =>
			api.listWorkEntryTags({
				workspaceId,
				userId,
				projectId: projectId ?? undefined,
			}),
		enabled: tab === "entries",
	});
	const tagOptions = tags.data ?? [];
	// The user's own agents (activity is always the user's own on Home).
	const agents = useAiAgents();
	const agentOptions = agents.data ?? [];
	const activeCount = [projectId, tag, agentId].filter(Boolean).length;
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
			{tag && (
				<FilterChip
					label={tag}
					removeLabel={t("reports.filter.remove")}
					onClear={() => onTagChange(null)}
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
						<FilterSelect
							label={t("home.filter.project")}
							value={projectId}
							options={projectOptions.map((p) => ({
								value: p.id,
								label: p.name,
							}))}
							onChange={onProjectChange}
						/>
						{tab === "entries" && (
							<FilterSelect
								label={t("home.filter.tag")}
								value={tag}
								options={tagOptions.map((x) => ({ value: x, label: x }))}
								onChange={onTagChange}
							/>
						)}
						{tab === "sessions" && (
							<FilterSelect
								label={t("home.filter.agent")}
								value={agentId}
								options={agentOptions.map((x) => ({
									value: x.id,
									label: aiAgentDisplayName(x),
								}))}
								onChange={onAgentChange}
							/>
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
								onTagChange(null);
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

/**
 * One filter field: a select with "All" first. Real values are prefixed so
 * none (a tag named "all", say) can be taken for "All".
 */
function FilterSelect({
	label,
	value,
	options,
	onChange,
}: {
	label: string;
	value: string | null;
	options: { value: string; label: string }[];
	onChange: (value: string | null) => void;
}) {
	const { t } = useTranslation();
	return (
		<div className="flex flex-col gap-1.5">
			<Label className="text-xs">{label}</Label>
			<Select
				value={value === null ? ALL : `=${value}`}
				onValueChange={(v) => onChange(v === ALL ? null : v.slice(1))}
			>
				<SelectTrigger className="h-9 w-full">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					<SelectItem value={ALL}>{t("home.filter.all")}</SelectItem>
					{options.map((option) => (
						<SelectItem key={option.value} value={`=${option.value}`}>
							{option.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</div>
	);
}

interface TimelineFilterScope {
	workspaceId: string;
	userId: string;
	from: string;
	to: string;
	projectId?: string;
}

/** The user's work entries by day. A day's heading starts its daily report. */
function EntriesView({
	filter,
	filtered,
	onCreateReport,
}: {
	filter: TimelineFilterScope & { tag?: string };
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

/** The user's sessions, one column per agent. */
function SessionsView({
	filter,
	timezone,
}: {
	filter: TimelineFilterScope & { agentId?: string };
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

/**
 * The issues and pull requests the user's own work entries and sessions of
 * the period point at, across the workspace's projects; each row's work time
 * and tokens are the user's own. A row opens the issue's panel with the
 * user's own work on it.
 */
function GithubView({
	filter,
	timezone,
	filtered,
}: {
	filter: TimelineFilterScope;
	timezone: string;
	filtered: boolean;
}) {
	const { t } = useTranslation();
	const { openEdit } = useEntryDialog();
	const me = useQuery({ queryKey: ["me"], queryFn: () => api.me() });
	const { workspaceId, ...query } = filter;
	const items = useQuery(githubItemsQuery(filter, timezone));
	const rows = items.data ?? [];
	const [viewing, setViewing] = useState<string | null>(null);
	const index = rows.findIndex((x) => githubKeyOf(x) === viewing);
	const open = index >= 0 ? rows[index] : undefined;
	const listRef = useRef<HTMLTableSectionElement>(null);
	useListKeyboardNav({
		length: rows.length,
		index,
		arrowKeys: index >= 0,
		onMove: (next) => {
			const row = rows[next];
			if (row) setViewing(githubKeyOf(row));
		},
		containerRef: listRef,
	});
	// Everything in the panel is the user's own.
	const person = () => ({
		name: me.data?.user.name ?? "",
		imageUrl: me.data?.user.imageUrl ?? null,
	});

	if (items.isPending) {
		return (
			<p className="text-muted-foreground p-4 text-center text-sm">
				{t("app.loading")}
			</p>
		);
	}
	if (items.isError) {
		return (
			<p className="text-muted-foreground text-sm">{t("errors.generic")}</p>
		);
	}
	if (rows.length === 0) {
		return (
			<p className="text-muted-foreground p-8 text-center text-sm">
				{filtered ? t("home.timeline.noMatch") : t("home.timeline.noGithub")}
			</p>
		);
	}
	const select = (row: ProjectGithubItem | undefined) =>
		row ? () => setViewing(githubKeyOf(row)) : undefined;
	return (
		<>
			<GithubTable
				rows={rows}
				selected={viewing}
				onSelect={setViewing}
				listRef={listRef}
			/>
			{open && (
				<DetailPanel
					item={{
						kind: "github",
						source: {
							workspaceId,
							projectId: query.projectId,
							userId: query.userId,
						},
						repo: open.repo,
						number: open.number,
						item: open.item,
					}}
					index={index}
					total={rows.length}
					onPrev={select(rows[index - 1])}
					onNext={select(rows[index + 1])}
					onClose={() => setViewing(null)}
					personOf={person}
					onEditEntry={openEdit}
				/>
			)}
		</>
	);
}

const githubKeyOf = (x: ProjectGithubItem) => `${x.repo}#${x.number}`;
