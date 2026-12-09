import {
	type AgentTokenStats,
	formatDuration,
	headlineTokens,
	type Project,
	resolveDateRange,
	shiftDays,
	todayInTimezone,
	type WorkEntry,
	type WorkEntryStats,
	type WorkspaceWithRole,
} from "@spantail/core";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { SettingsIcon, SlidersHorizontalIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { DailyBars } from "@/components/dashboard/daily-bars";
import { Donut, type DonutItem } from "@/components/dashboard/donut";
import {
	type DashboardPeriod,
	PeriodSelector,
	periodLabelKey,
} from "@/components/dashboard/period-selector";
import {
	buildDailyWindow,
	daysInclusive,
} from "@/components/dashboard/stats-math";
import { useEntryDialog } from "@/components/entry-dialog";
import { FilterChip } from "@/components/filter-chip";
import { entryGithubRefs, GithubRefChip } from "@/components/github-refs";
import { PersonAvatar } from "@/components/person-avatar";
import {
	type MemberColumn,
	MemberDays,
	PROJECT_TITLE_HEIGHT,
} from "@/components/project/member-days";
import {
	type BlankCopy,
	ProjectBlank,
} from "@/components/project/project-blank";
import { ProjectIcon } from "@/components/project-icon";
import { Badge } from "@/components/ui/badge";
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useEntryRowNav } from "@/hooks/use-entry-row-nav";
import { useMemberPages } from "@/hooks/use-member-pages";
import { useProjects } from "@/hooks/use-projects";
import { useUserTimezone } from "@/hooks/use-user-timezone";
import { api } from "@/lib/api";
import { useDocumentTitle } from "@/lib/document-title";
import { formatCompactNumber, formatDateRange, formatDay } from "@/lib/format";
import { hueFromString } from "@/lib/hue";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/lib/workspace";

/** Who the page is narrowed to: a member, or one member's bot. */
type MemberFilter =
	| { kind: "user"; userId: string }
	| { kind: "bot"; userId: string; name: string };

const filterValue = (filter: MemberFilter | null) =>
	filter === null
		? "all"
		: filter.kind === "user"
			? `u:${filter.userId}`
			: `b:${JSON.stringify([filter.userId, filter.name])}`;

function parseFilterValue(value: string): MemberFilter | null {
	if (value.startsWith("u:")) return { kind: "user", userId: value.slice(2) };
	if (value.startsWith("b:")) {
		const [userId, name] = JSON.parse(value.slice(2)) as [string, string];
		return { kind: "bot", userId, name };
	}
	return null;
}

export const Route = createFileRoute(
	"/_authed/w/$wsSlug/projects/$projectSlug",
)({
	component: ProjectPage,
});

function ProjectPage() {
	const { t } = useTranslation();
	const { projectSlug } = Route.useParams();
	const { current } = useWorkspace();
	// The project is resolved from the workspace's project list (the same query
	// the sidebar loads), so a slug outside this workspace simply isn't found —
	// there is no cross-workspace data to guard against.
	const projects = useProjects();
	const project = (projects.data ?? []).find((p) => p.slug === projectSlug);

	// Once the project list settles without a match, fall back to the section
	// title so a missing project never leaves a stale name in the tab.
	useDocumentTitle(
		!current || projects.isPending
			? undefined
			: `${project ? project.name : t("nav.projects")} | ${current.name}`,
	);

	if (!current) {
		return (
			<p className="text-muted-foreground p-4 text-sm">
				{t("workspace.empty.title")}
			</p>
		);
	}
	if (projects.isPending) {
		return (
			<p className="text-muted-foreground p-4 text-center text-sm">
				{t("app.loading")}
			</p>
		);
	}
	if (!project) {
		return (
			<div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
				<p className="text-muted-foreground text-sm">
					{t("projects.notFound")}
				</p>
				<Button asChild variant="outline">
					<Link to="/">{t("projects.backHome")}</Link>
				</Button>
			</div>
		);
	}
	return <ProjectView key={project.id} project={project} workspace={current} />;
}

/** Days with something, from stats' per-day buckets. */
const datesOfWork = (stats: WorkEntryStats | undefined) =>
	(stats?.byDate ?? []).filter((d) => d.minutes > 0).map((d) => d.date);
// Every day with a session, its usage known or not.
const datesOfTokens = (stats: AgentTokenStats | undefined) =>
	stats?.dates ?? [];

/**
 * A project's page: what everyone did in it over a period — work time and
 * tokens per day and per member, and each member's work entries. The page can
 * be narrowed to a member or to one member's bot.
 */
type TokenKind = "total" | "input" | "output";

function ProjectView({
	project,
	workspace,
}: {
	project: Project;
	workspace: WorkspaceWithRole;
}) {
	const { t, i18n } = useTranslation();
	const timezone = useUserTimezone();
	const navigate = useNavigate();
	const { openCreate, openView } = useEntryDialog();
	const workspaceId = workspace.id;
	const admin = workspace.role === "owner" || workspace.role === "admin";
	const archived = project.status === "archived";
	const today = todayInTimezone(timezone);

	const [period, setPeriod] = useState<DashboardPeriod>("last_30_days");
	const range = resolveDateRange(period, timezone);
	const [filter, setFilter] = useState<MemberFilter | null>(null);
	const [dailyMode, setDailyMode] = useState<"time" | "tokens">("time");
	const userId = filter?.userId;
	const botName = filter?.kind === "bot" ? filter.name : undefined;
	const isBot = filter?.kind === "bot";
	const narrowed = filter !== null;

	const periodLabel =
		typeof period === "string"
			? t(periodLabelKey(period))
			: formatDateRange(range.from, range.to, i18n.language, { now: today });
	// The period inside a sentence ("… in the last 30 days").
	const inPeriod =
		typeof period === "string"
			? t(`projectPage.inPeriod.${period}`)
			: t("projectPage.inPeriod.range", { range: periodLabel });

	const members = useQuery({
		queryKey: ["members", workspaceId],
		queryFn: () => api.listMembers(workspaceId),
	});
	const projectMembers = useQuery({
		queryKey: ["project-members", project.id],
		queryFn: () => api.listProjectMembers(project.id),
	});
	const person = (id: string) => {
		const m = members.data?.find((x) => x.userId === id);
		return { name: m?.name ?? id, imageUrl: m?.imageUrl ?? null };
	};

	// Work time: the period (narrowed), and for the blank states every date of
	// the project, of the narrowed member, and the period for everyone.
	const workQuery = (q: { userId?: string; from?: string; to?: string }) => ({
		queryKey: ["work-entry-stats", workspaceId, "project", project.id, q],
		queryFn: () =>
			api.getWorkEntryStats({ workspaceId, projectId: project.id, ...q }),
	});
	const workQueryResult = useQuery({
		...workQuery({ userId, from: range.from, to: range.to }),
		enabled: !isBot,
	});
	// Bots log no work: a disabled query would still hand back the member's
	// cached work time under the same key.
	const workData = isBot ? undefined : workQueryResult.data;
	const workEver = useQuery(workQuery({}));
	const workMemberEver = useQuery({
		...workQuery({ userId }),
		enabled: narrowed && !isBot,
	});
	const workPeriodAll = useQuery({
		...workQuery({ from: range.from, to: range.to }),
		enabled: narrowed,
	});

	// Tokens likewise; here they may be added up across agents, since the
	// charts show trends (input + output).
	const tokenQuery = (q: {
		userId?: string;
		botName?: string;
		from?: string;
		to?: string;
	}) => ({
		// Sessions fall on days in the viewer's timezone.
		queryKey: [
			"agent-token-stats",
			workspaceId,
			"project",
			project.id,
			q,
			timezone,
		],
		queryFn: () =>
			api.getAgentTokenStats({ workspaceId, projectId: project.id, ...q }),
	});
	const tokens = useQuery(
		tokenQuery({ userId, botName, from: range.from, to: range.to }),
	);
	const tokensEver = useQuery(tokenQuery({}));
	const tokensMemberEver = useQuery({
		...tokenQuery({ userId, botName }),
		enabled: narrowed,
	});
	const tokensPeriodAll = useQuery({
		...tokenQuery({ from: range.from, to: range.to }),
		enabled: narrowed,
	});

	// The filter: the project's members, then the bots that ran sessions here.
	// Members are the project's members plus anyone with work or sessions in
	// it (an admin who logs work without joining, someone since removed).
	const memberIds = new Set([
		...(projectMembers.data ?? []).map((m) => m.userId),
		...(workEver.data?.byUser ?? []).map((row) => row.userId),
		...(tokensEver.data?.agents ?? []).flatMap((row) =>
			row.userId ? [row.userId] : [],
		),
	]);
	const memberOptions = [...memberIds]
		.map((id) => ({
			value: filterValue({ kind: "user", userId: id }),
			label: person(id).name,
		}))
		.sort((a, b) => a.label.localeCompare(b.label, i18n.language));
	const botOptions = (tokensEver.data?.bots ?? []).map((bot) => ({
		value: filterValue({ kind: "bot", userId: bot.userId, name: bot.name }),
		label: t("projectPage.botOption", {
			bot: bot.name,
			owner: person(bot.userId).name,
		}),
	}));
	const filterLabel =
		filter === null
			? ""
			: filter.kind === "bot"
				? t("projectPage.botOption", {
						bot: filter.name,
						owner: person(filter.userId).name,
					})
				: person(filter.userId).name;
	const changeFilter = (next: MemberFilter | null) => setFilter(next);

	// Per member: work time, and tokens (their agents', their bots' included).
	const workByMember: DonutItem[] = (workData?.byUser ?? []).map((row) => {
		const p = person(row.userId);
		return {
			key: row.userId,
			label: p.name,
			value: row.minutes,
			hue: hueFromString(p.name),
			lead: <PersonAvatar name={p.name} imageUrl={p.imageUrl} size={16} />,
		};
	});
	// Each member's tokens of one kind — input + output, input, or output —
	// every agent of theirs together, most first.
	const tokensOf = (kind: TokenKind): DonutItem[] => {
		const byUser = new Map<string, number>();
		for (const row of tokens.data?.agents ?? []) {
			if (!row.userId || !row.tokens) continue;
			const value =
				kind === "input"
					? row.tokens.inputTokens
					: kind === "output"
						? row.tokens.outputTokens
						: headlineTokens(row.tokens);
			byUser.set(row.userId, (byUser.get(row.userId) ?? 0) + value);
		}
		return [...byUser]
			.filter(([, value]) => value > 0)
			.sort(([, a], [, b]) => b - a)
			.map(([id, value]) => {
				const p = person(id);
				return {
					key: id,
					label: p.name,
					value,
					hue: hueFromString(p.name),
					lead: <PersonAvatar name={p.name} imageUrl={p.imageUrl} size={16} />,
				};
			});
	};
	const tokensByMember = tokensOf("total");
	const tokenTotal = tokensByMember.reduce((sum, item) => sum + item.value, 0);
	// The Tokens card's switch picks the kind its ring and total show.
	const [tokenKind, setTokenKind] = useState<TokenKind>("total");
	const tokenItems =
		tokenKind === "total" ? tokensByMember : tokensOf(tokenKind);
	const workTotal = workData?.totalMinutes ?? 0;

	const days = daysInclusive(range.from, range.to);
	const workDaily = buildDailyWindow(
		new Map((workData?.byDate ?? []).map((row) => [row.date, row])),
		range.from,
		days,
	);
	const tokensByDate = new Map<string, number>();
	for (const row of tokens.data?.agents ?? []) {
		for (const day of row.byDate) {
			tokensByDate.set(
				day.date,
				(tokensByDate.get(day.date) ?? 0) + headlineTokens(day.tokens),
			);
		}
	}
	const tokenDaily = workDaily.map((day) => ({
		...day,
		minutes: tokensByDate.get(day.date) ?? 0,
	}));

	// Blank states: why a card or tab is empty, in this order — nothing ever
	// (or archived first); the narrowed member has none in the period while
	// others do; the narrowed member has none ever; nothing in the period (with
	// the nearest day that has some, and a way to jump there).
	const noun = (kind: "work" | "ai") =>
		t(
			kind === "work"
				? "projectPage.blank.workNoun"
				: "projectPage.blank.aiNoun",
		);
	const blankState = (kind: "work" | "ai") => {
		const ever =
			kind === "work"
				? datesOfWork(workEver.data)
				: datesOfTokens(tokensEver.data);
		const hasEver =
			kind === "work"
				? (workEver.data?.entryCount ?? 0) > 0
				: (tokensEver.data?.agents.length ?? 0) > 0;
		if (!hasEver) return { state: "never" as const };
		if (narrowed) {
			const periodAll =
				kind === "work"
					? (workPeriodAll.data?.entryCount ?? 0) > 0
					: (tokensPeriodAll.data?.agents.length ?? 0) > 0;
			if (periodAll) return { state: "member" as const };
		}
		const mine = narrowed
			? kind === "work"
				? datesOfWork(workMemberEver.data)
				: datesOfTokens(tokensMemberEver.data)
			: ever;
		if (narrowed && mine.length === 0) return { state: "memberNever" as const };
		const before = mine.filter((d) => d < range.from).sort();
		const after = mine.filter((d) => d > range.to).sort();
		const target = before.at(-1) ?? after[0];
		return { state: "period" as const, target, ended: before.length > 0 };
	};
	const jumpTo = (date: string) =>
		setPeriod({ from: shiftDays(date, -29), to: date });
	const clearFilter = {
		label: t("projectPage.blank.clearFilter"),
		onClick: () => changeFilter(null),
	};
	const blankCopy = (kind: "work" | "ai", size: "tab" | "card"): BlankCopy => {
		const b = blankState(kind);
		const card = size === "card";
		if (b.state === "never") {
			if (archived)
				return {
					title: t("projectPage.blank.archivedNever", { noun: noun(kind) }),
				};
			if (card)
				return {
					title: t(
						kind === "work"
							? "projectPage.blank.workNeverCard"
							: "projectPage.blank.aiNeverCard",
					),
				};
			return {
				title: t("projectPage.blank.workNever"),
				text: t("projectPage.blank.workNeverText"),
				actions: [
					{ label: t("nav.logWork"), onClick: () => openCreate() },
					...(admin
						? [
								{
									label: t("projectPage.blank.manageMembers"),
									onClick: () => navigate({ to: "/settings/projects" }),
								},
							]
						: []),
				],
			};
		}
		if (isBot && kind === "work")
			return {
				title: t("projectPage.blank.botsNoWork"),
				actions: card ? undefined : [clearFilter],
			};
		if (b.state === "member")
			return {
				title: t("projectPage.blank.member", {
					noun: noun(kind),
					member: filterLabel,
					period: inPeriod,
				}),
				actions: card ? undefined : [clearFilter],
			};
		if (b.state === "memberNever")
			return {
				title: t("projectPage.blank.memberNever", {
					noun: noun(kind),
					member: filterLabel,
				}),
				actions: card ? undefined : [clearFilter],
			};
		const title = t("projectPage.blank.period", {
			noun: noun(kind),
			period: inPeriod,
		});
		if (card || !b.target) return { title };
		const date = formatDay(b.target, i18n.language, { now: today });
		return {
			title,
			text:
				t(b.ended ? "projectPage.blank.lastOn" : "projectPage.blank.someOn", {
					date,
				}) + (archived && b.ended ? t("projectPage.blank.archivedEnded") : ""),
			actions: [
				{
					label: t("projectPage.blank.jump", {
						date: formatDay(b.target, i18n.language, {
							now: today,
							weekday: "none",
						}),
					}),
					onClick: () => jumpTo(b.target as string),
				},
			],
		};
	};
	// The cards and blank states speak only once every query they read has
	// answered; a failed one says so rather than passing for an empty period.
	const statQueries = [
		...(isBot ? [] : [workQueryResult]),
		tokens,
		workEver,
		tokensEver,
		...(narrowed
			? [
					...(isBot ? [] : [workMemberEver]),
					tokensMemberEver,
					workPeriodAll,
					tokensPeriodAll,
				]
			: []),
	];
	const failed = statQueries.some((q) => q.isError);
	const loaded = statQueries.every((q) => q.isSuccess);

	// The work-entry tab: one column per member active in the period, most work
	// time first (the donut's order); newest first within a column. Their
	// totals and days are the server's (the stats), so entries load a page at a
	// time as the reader scrolls, each member on their own.
	const workOn = new Map(
		(workData?.byUserDate ?? []).map((row) => [
			`${row.userId} ${row.date}`,
			row,
		]),
	);
	const workMembers = (workData?.byUser ?? []).map((row) => row.userId);
	const entries = useMemberPages({
		queryKey: [
			"work-entries",
			workspaceId,
			"project",
			project.id,
			{ from: range.from, to: range.to, userId },
		],
		members: workMembers,
		days: [...new Set((workData?.byUserDate ?? []).map((row) => row.date))]
			.sort()
			.reverse(),
		countOf: (id, day) =>
			day
				? (workOn.get(`${id} ${day}`)?.count ?? 0)
				: (workData?.byUser.find((row) => row.userId === id)?.count ?? 0),
		dayOf: (entry: WorkEntry) => entry.entryDate,
		fetchPage: (id, offset, limit) =>
			api.listWorkEntries({
				workspaceId,
				projectId: project.id,
				userId: id,
				from: range.from,
				to: range.to,
				limit,
				offset,
			}),
		enabled: !isBot,
	});
	const columns: MemberColumn<WorkEntry>[] = workMembers.map((id) => ({
		userId: id,
		...person(id),
		rows: entries.rowsOf(id),
	}));
	// ↑/↓ and the panel walk the columns one after another.
	const navEntries = columns.flatMap((c) => c.rows);
	const listRef = useRef<HTMLDivElement>(null);
	const entriesLoading =
		!isBot &&
		!entries.error &&
		(workQueryResult.isPending ||
			(entries.shownDays.length === 0 && entries.more));
	const { activeIndex } = useEntryRowNav(navEntries, listRef);
	const selectedKey = navEntries[activeIndex]?.id ?? null;

	// The title row pins at the top once scrolled past (a sentinel above it).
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

	const dailyTokens = dailyMode === "tokens";
	const dailyKind = dailyTokens ? "ai" : "work";
	const dailyEmpty = dailyTokens
		? tokenDaily.every((d) => d.minutes === 0)
		: isBot || workDaily.every((d) => d.minutes === 0);
	// Sessions whose usage is all unknown are activity all the same: their
	// tokens are unknown, never "no activity" and never 0.
	const agentRows = tokens.data?.agents ?? [];
	const tokensUnknown =
		agentRows.length > 0 && agentRows.every((row) => row.tokens === null);
	// Known usage that adds up to no input or output (cache only, say).
	const tokensZero = agentRows.length > 0 && !tokensUnknown && tokenTotal === 0;
	const unknownBlank =
		tokensUnknown || tokensZero ? (
			<ProjectBlank
				size="card"
				title={t(
					tokensUnknown
						? "projectPage.blank.tokensUnknown"
						: "projectPage.blank.tokensZero.total",
				)}
			/>
		) : null;
	// The Tokens card's own: known usage that has none of the kind it shows
	// (output only, with Input picked) is zero, not "no activity".
	const tokenKindZero =
		agentRows.length > 0 &&
		!tokensUnknown &&
		tokenItems.every((item) => item.value === 0);
	const tokenCardBlank =
		tokensUnknown || tokenKindZero ? (
			<ProjectBlank
				size="card"
				title={t(
					tokensUnknown
						? "projectPage.blank.tokensUnknown"
						: `projectPage.blank.tokensZero.${tokenKind}`,
				)}
			/>
		) : null;
	const dailyBlank = () => {
		if (dailyTokens && unknownBlank) return unknownBlank;
		const card = blankCopy(dailyKind, "card");
		const full = blankCopy(dailyKind, "tab");
		const actions =
			blankState(dailyKind).state === "never" ? undefined : full.actions;
		return <ProjectBlank size="card" title={card.title} actions={actions} />;
	};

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
				<div className="flex min-w-0 flex-col gap-1.5">
					<div className="flex items-center gap-2">
						<ProjectIcon project={project} size={24} />
						<h1 className="font-heading text-xl font-semibold tracking-tight">
							{project.name}
						</h1>
						{archived && (
							<Badge variant="secondary">
								{t("settings.projects.status.archived")}
							</Badge>
						)}
					</div>
					{project.description && (
						<p
							className={cn(
								"text-muted-foreground text-sm",
								stuck && "truncate",
							)}
						>
							{project.description}
						</p>
					)}
				</div>
				<div className="flex shrink-0 items-center gap-2">
					{admin && (
						<Button
							asChild
							variant="ghost"
							size="sm"
							className="text-muted-foreground"
						>
							<Link to="/settings/projects">
								<SettingsIcon />
								{t("projectPage.settings")}
							</Link>
						</Button>
					)}
					<Popover>
						<PopoverTrigger asChild>
							<Button variant={narrowed ? "secondary" : "outline"} size="sm">
								<SlidersHorizontalIcon />
								{t("reports.filterAction")}
								{narrowed && (
									<span className="bg-foreground text-background ml-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold tabular-nums">
										1
									</span>
								)}
							</Button>
						</PopoverTrigger>
						<PopoverContent align="end" className="w-80">
							<div className="flex flex-col gap-1.5">
								<Label className="text-xs">{t("entries.filter.member")}</Label>
								<Select
									value={filterValue(filter)}
									onValueChange={(v) => changeFilter(parseFilterValue(v))}
								>
									<SelectTrigger className="h-9 w-full">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="all">
											{t("entries.filter.allMembers")}
										</SelectItem>
										{[...memberOptions, ...botOptions].map((option) => (
											<SelectItem key={option.value} value={option.value}>
												{option.label}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
							<div className="mt-4 flex items-center justify-between">
								<Button
									variant="ghost"
									size="sm"
									className="text-muted-foreground h-8 px-2"
									disabled={!narrowed}
									onClick={() => changeFilter(null)}
								>
									{t("reports.filter.clear")}
								</Button>
								<PopoverClose asChild>
									<Button size="sm">{t("reports.filter.done")}</Button>
								</PopoverClose>
							</div>
						</PopoverContent>
					</Popover>
					<PeriodSelector value={period} onChange={setPeriod} />
				</div>
			</div>
			{narrowed && (
				<div className="-mt-4 flex flex-wrap items-center gap-2">
					<FilterChip
						label={filterLabel}
						removeLabel={t("reports.filter.remove")}
						onClear={() => changeFilter(null)}
					/>
				</div>
			)}
			{archived && (
				<p className="text-muted-foreground -mt-3 text-sm">
					{t("projectPage.archivedNote")}
				</p>
			)}

			{failed ? (
				<p className="text-muted-foreground rounded-xl border p-5 text-sm">
					{t("errors.generic")}
				</p>
			) : (
				<div className="grid gap-4 lg:grid-cols-2">
					<DailyBars
						className="lg:col-span-2"
						title={t("home.daily.title")}
						daily={dailyTokens ? tokenDaily : workDaily}
						total={
							dailyTokens
								? tokenDaily.reduce((sum, d) => sum + d.minutes, 0)
								: workTotal
						}
						formatValue={dailyTokens ? formatCompactNumber : formatDuration}
						periodLabel={periodLabel}
						summaryInHeader
						action={
							<Tabs
								value={dailyMode}
								onValueChange={(v) => setDailyMode(v as "time" | "tokens")}
							>
								<TabsList className="h-7">
									<TabsTrigger value="time" className="px-2 text-xs">
										{t("home.summary.workTime")}
									</TabsTrigger>
									<TabsTrigger value="tokens" className="px-2 text-xs">
										{t("home.summary.tokens")}
									</TabsTrigger>
								</TabsList>
							</Tabs>
						}
						empty={loaded && dailyEmpty ? dailyBlank() : undefined}
					/>
					<Donut
						title={t("home.summary.workTime")}
						periodLabel={periodLabel}
						items={workByMember}
						total={workTotal}
						formatValue={formatDuration}
						centerCaption={t("projectPage.workTimeCaption")}
						totalOnly
						empty={
							loaded ? (
								<ProjectBlank size="card" {...blankCopy("work", "card")} />
							) : null
						}
					/>
					<Donut
						title={t("home.summary.tokens")}
						periodLabel={periodLabel}
						items={tokenItems}
						total={tokenItems.reduce((sum, item) => sum + item.value, 0)}
						formatValue={formatCompactNumber}
						formatTotal={formatCompactNumber}
						centerCaption={t(`projectPage.tokenCaption.${tokenKind}`)}
						totalOnly
						action={
							tokensByMember.length > 0 ? (
								<Tabs
									value={tokenKind}
									onValueChange={(v) => setTokenKind(v as TokenKind)}
								>
									<TabsList
										className="h-7"
										aria-label={t("projectPage.tokenKindLabel")}
									>
										{(["total", "input", "output"] as const).map((kind) => (
											<TabsTrigger
												key={kind}
												value={kind}
												className="px-2 text-xs"
											>
												{t(`projectPage.tokenKind.${kind}`)}
											</TabsTrigger>
										))}
									</TabsList>
								</Tabs>
							) : undefined
						}
						empty={
							loaded
								? (tokenCardBlank ?? (
										<ProjectBlank size="card" {...blankCopy("ai", "card")} />
									))
								: null
						}
					/>
				</div>
			)}

			<section className="flex flex-col gap-3">
				<div
					role="tablist"
					className="bg-background sticky z-[15] -mx-4 flex h-11 items-end gap-1 border-b px-4 md:-mx-8 md:px-8"
					style={{ top: PROJECT_TITLE_HEIGHT }}
				>
					<button
						type="button"
						role="tab"
						aria-selected
						className="border-foreground text-foreground -mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium"
					>
						{t("projectPage.tabs.work")}
					</button>
				</div>
				<div ref={listRef}>
					{entriesLoading ? (
						<p className="text-muted-foreground p-4 text-center text-sm">
							{t("app.loading")}
						</p>
					) : entries.error || workQueryResult.isError ? (
						<div className="flex flex-col items-center gap-2 p-4 text-center">
							<p className="text-muted-foreground text-sm">
								{t("errors.generic")}
							</p>
							<Button
								variant="outline"
								size="sm"
								onClick={() => {
									entries.retry();
									workQueryResult.refetch();
								}}
							>
								{t("projectPage.retry")}
							</Button>
						</div>
					) : columns.length === 0 || isBot ? (
						loaded && <ProjectBlank {...blankCopy("work", "tab")} />
					) : (
						<MemberDays
							columns={columns}
							days={entries.shownDays}
							more={entries.more ? t("app.loading") : null}
							onNearEnd={entries.setNear}
							dayOf={(entry) => entry.entryDate}
							keyOf={(entry) => entry.id}
							selectedKey={selectedKey}
							empty={t("projectPage.noEntriesThisDay")}
							total={(id, day) => {
								const minutes = day
									? workOn.get(`${id} ${day}`)?.minutes
									: workData?.byUser.find((row) => row.userId === id)?.minutes;
								return minutes === undefined ? null : (
									<span
										className={cn(
											"text-foreground font-semibold tabular-nums",
											day ? "text-sm" : "text-base",
										)}
									>
										{formatDuration(minutes)}
									</span>
								);
							}}
							item={(entry) => (
								<MemberEntry
									entry={entry}
									selected={entry.id === selectedKey}
									onSelect={() => openView(entry)}
								/>
							)}
						/>
					)}
				</div>
			</section>
		</div>
	);
}

/** A work entry in its member's column: what and how long, refs and tags. */
function MemberEntry({
	entry,
	selected,
	onSelect,
}: {
	entry: WorkEntry;
	selected: boolean;
	onSelect: () => void;
}) {
	const ref = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		if (selected) ref.current?.scrollIntoView({ block: "nearest" });
	}, [selected]);
	const refs = entryGithubRefs(entry);
	return (
		<button
			ref={ref}
			type="button"
			onClick={onSelect}
			aria-current={selected ? "true" : undefined}
			className={cn(
				"-mx-2 w-[calc(100%+1rem)] scroll-mt-48 rounded-lg px-2 py-2 text-left transition-colors",
				selected
					? "bg-muted [&_[data-slot=badge]]:bg-background"
					: "hover:bg-muted/50",
			)}
		>
			<span className="flex items-start justify-between gap-3">
				<span
					className="min-w-0 truncate text-sm leading-snug"
					title={entry.description}
				>
					{entry.description}
				</span>
				<span className="text-muted-foreground shrink-0 pt-px text-sm tabular-nums">
					{formatDuration(entry.durationMinutes)}
				</span>
			</span>
			{(refs.length > 0 || entry.tags.length > 0) && (
				<span className="mt-1.5 flex flex-wrap items-center gap-1.5">
					{refs.map((issue) => (
						<GithubRefChip
							key={`${issue.fullName}#${issue.number}`}
							issue={issue}
						/>
					))}
					{entry.tags.map((tag) => (
						<Badge key={tag} variant="secondary">
							{tag}
						</Badge>
					))}
				</span>
			)}
		</button>
	);
}
