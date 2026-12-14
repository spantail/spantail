import {
	type AgentSession,
	agentSessionTokenTotals,
	aiAgentDisplayName,
	formatDuration,
	type GithubIssueRef,
	type GithubItemFacts,
	githubItemKey,
	headlineTokens,
	type Project,
	resolveDateRange,
	shiftDays,
	todayInTimezone,
	type WorkEntry,
	type WorkspaceWithRole,
} from "@spantail/core";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { BotIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AgentTypeIcon } from "@/components/agent-icon";
import { CountPill } from "@/components/count-pill";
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
import { DetailPanel } from "@/components/detail-panel";
import { useEntryDialog } from "@/components/entry-dialog";
import {
	distinctGithubRefs,
	entryGithubRefs,
	GithubRefChip,
} from "@/components/github-refs";
import { captureGuideUrl } from "@/components/home/capture-guide";
import { TokenSplit } from "@/components/home/token-split";
import { PersonAvatar } from "@/components/person-avatar";
import { GithubTab, projectGithubQuery } from "@/components/project/github-tab";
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
import { FilterSelect, TabFilter } from "@/components/tab-filter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UnknownMark } from "@/components/unknown-mark";
import { useEntryRowNav } from "@/hooks/use-entry-row-nav";
import { useListKeyboardNav } from "@/hooks/use-list-keyboard-nav";
import { useMemberPages } from "@/hooks/use-member-pages";
import { useProjects } from "@/hooks/use-projects";
import { useUserTimezone } from "@/hooks/use-user-timezone";
import { api } from "@/lib/api";
import { useDocumentTitle } from "@/lib/document-title";
import { formatCompactNumber, formatDateRange, formatDay } from "@/lib/format";
import { type TokenViews, tokenViews } from "@/lib/session-summary";
import { tokensAcrossAgents } from "@/lib/tokens-across-agents";
import { cn } from "@/lib/utils";
import { type WorkViews, workViews } from "@/lib/work-summary";
import { useWorkspace } from "@/lib/workspace";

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
const datesOfWork = (stats: WorkViews | undefined) =>
	(stats?.byDate ?? []).filter((d) => d.minutes > 0).map((d) => d.date);
// Every day with a session, its usage known or not.
const datesOfTokens = (stats: TokenViews | undefined) => stats?.dates ?? [];

/**
 * A project's page: what everyone did in it over a period — work time and
 * tokens per day and per member, and each member's work entries. The page can
 * be narrowed to a member (their bots' sessions included).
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
	const { openCreate, openEdit, closeView } = useEntryDialog();
	const me = useQuery({ queryKey: ["me"], queryFn: () => api.me() });
	const workspaceId = workspace.id;
	const admin = workspace.role === "owner" || workspace.role === "admin";
	const archived = project.status === "archived";
	const today = todayInTimezone(timezone);

	const [period, setPeriod] = useState<DashboardPeriod>("last_30_days");
	const range = resolveDateRange(period, timezone);
	const [dailyMode, setDailyMode] = useState<"time" | "tokens">("time");
	const [tab, setTab] = useState<"work" | "ai" | "gh">("work");
	// The filters narrow the tabs only, never the cards above them. The member
	// carries over between tabs; the tag (work entries) and the agent
	// (sessions) belong to one tab each. An agent is one member's, so it is
	// picked after the member and goes when the member changes.
	const [userId, setUserId] = useState<string | undefined>();
	const [tag, setTag] = useState<string | null>(null);
	const [agentId, setAgentId] = useState<string | null>(null);
	const narrowed = userId !== undefined;
	const changeMember = (next: string | undefined) => {
		setUserId(next);
		setAgentId(null);
	};
	const clearFilters = () => {
		setUserId(undefined);
		setTag(null);
		setAgentId(null);
	};
	const scope: TabScope = {
		workspaceId,
		projectId: project.id,
		from: range.from,
		to: range.to,
		userId,
		tag: tag ?? undefined,
		agentId: agentId ?? undefined,
	};
	// GitHub's facts on the period's issues and pull requests (the GitHub
	// tab's list): the other tabs' "#12" chips show issue or PR by them.
	const githubItems = useQuery(
		projectGithubQuery(
			project.id,
			{ from: range.from, to: range.to, userId },
			timezone,
		),
	);
	const githubFacts = new Map(
		(githubItems.data ?? []).map((row) => [
			githubItemKey(row.repo, row.number),
			row.item,
		]),
	);
	const factsOf: FactsOf = (ref) =>
		githubFacts.get(githubItemKey(ref.fullName, ref.number)) ?? null;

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

	// Work time: the period (the cards; the work tab's, filtered), and for the
	// blank states every date of the project and of the filtered member.
	const workQuery = (q: {
		userId?: string;
		tag?: string;
		from?: string;
		to?: string;
	}) => ({
		queryKey: ["work-entry-summary", workspaceId, "project", project.id, q],
		queryFn: () =>
			api.getWorkEntrySummary({
				workspaceId,
				projectId: project.id,
				...q,
				groupBy: ["user", "date"],
			}),
		select: workViews,
	});
	const workQueryResult = useQuery(
		workQuery({ from: range.from, to: range.to }),
	);
	const workData = workQueryResult.data;
	const workTab = useQuery(
		workQuery({ userId, tag: scope.tag, from: range.from, to: range.to }),
	);
	const workEver = useQuery(workQuery({}));
	const workMemberEver = useQuery({
		...workQuery({ userId }),
		enabled: narrowed,
	});

	// Tokens likewise; here they may be added up across agents, since the
	// charts show trends (input + output).
	const tokenQuery = (q: {
		userId?: string;
		agentId?: string;
		from?: string;
		to?: string;
	}) => ({
		// Sessions fall on days in the viewer's timezone.
		queryKey: [
			"agent-session-summary",
			workspaceId,
			"project",
			project.id,
			q,
			timezone,
		],
		// The bot key also names each session's user.
		queryFn: () =>
			api.getAgentSessionSummary({
				workspaceId,
				projectId: project.id,
				...q,
				groupBy: ["date", "bot"],
			}),
		select: tokenViews,
	});
	const tokens = useQuery(tokenQuery({ from: range.from, to: range.to }));
	const tokensTab = useQuery(
		tokenQuery({
			userId,
			agentId: scope.agentId,
			from: range.from,
			to: range.to,
		}),
	);
	const tokensEver = useQuery(tokenQuery({}));
	// The repositories mapped to this project, for the agent tab's checklist.
	const mappings = useQuery({
		queryKey: ["github-mappings", workspaceId],
		queryFn: () => api.listGithubMappings(workspaceId),
	});
	const repos = (mappings.data ?? [])
		.filter((m) => m.projectId === project.id)
		.map((m) => m.repoFullName);
	const tokensMemberEver = useQuery({
		...tokenQuery({ userId }),
		enabled: narrowed,
	});

	// The filter: the project's members plus anyone with work or sessions in
	// it (an admin who logs work without joining, someone since removed).
	const memberIds = new Set([
		...(projectMembers.data ?? []).map((m) => m.userId),
		...(workEver.data?.byUser ?? []).map((row) => row.userId),
		...(tokensEver.data?.agents ?? []).flatMap((row) =>
			row.userId ? [row.userId] : [],
		),
	]);
	const memberOptions = [...memberIds]
		.map((id) => ({ value: id, label: person(id).name }))
		.sort((a, b) => a.label.localeCompare(b.label, i18n.language));
	const filterLabel = userId === undefined ? "" : person(userId).name;
	// The member's agents in this project, for the sessions tab's agent field.
	const agentOptions = (tokensEver.data?.agents ?? [])
		.filter((row) => userId !== undefined && row.userId === userId)
		.map((row) => ({
			value: row.agent.id,
			label: aiAgentDisplayName(row.agent),
		}));
	// The project's tags (the member's, when picked), for the work tab's field.
	const tags = useQuery({
		queryKey: [
			"work-entry-tags",
			workspaceId,
			{ projectId: project.id, userId },
		],
		queryFn: () =>
			api.listWorkEntryTags({ workspaceId, projectId: project.id, userId }),
		enabled: tab === "work",
	});
	const activeFilters = [
		narrowed,
		tab === "work" && tag !== null,
		tab === "ai" && agentId !== null,
	].filter(Boolean).length;
	// How many rows each tab lists, under its own filters.
	const tabCounts = {
		work: workTab.data?.entryCount,
		ai: tokensTab.data?.byUserDate.reduce((n, b) => n + b.sessions, 0),
		gh: githubItems.data?.length,
	};

	// One hue per member, spread evenly around the wheel in name order, so no
	// two members' slices share a colour and both cards colour a member alike.
	const memberHue = new Map(
		memberOptions.map((o, i) => [
			o.value,
			Math.round((i * 360) / memberOptions.length),
		]),
	);
	// Per member: work time, and tokens (their agents', their bots' included).
	const workByMember: DonutItem[] = (workData?.byUser ?? []).map((row) => {
		const p = person(row.userId);
		return {
			key: row.userId,
			label: p.name,
			value: row.minutes,
			hue: memberHue.get(row.userId) ?? 0,
			lead: <PersonAvatar name={p.name} imageUrl={p.imageUrl} size={16} />,
		};
	});
	// Each member's tokens of one kind — input + output, input, or output —
	// every agent of theirs together, most first.
	// Sessions of unknown usage, per member and in all: marked beside the
	// Tokens card's figures, never added as 0.
	const unknownByUser = new Map<string, number>();
	for (const b of tokens.data?.byUserDate ?? []) {
		if (b.unknownSessions > 0)
			unknownByUser.set(
				b.userId,
				(unknownByUser.get(b.userId) ?? 0) + b.unknownSessions,
			);
	}
	const unknownSessions = [...unknownByUser.values()].reduce(
		(sum, n) => sum + n,
		0,
	);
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
					hue: memberHue.get(id) ?? 0,
					lead: <PersonAvatar name={p.name} imageUrl={p.imageUrl} size={16} />,
					note: unknownByUser.has(id) ? (
						<UnknownMark count={unknownByUser.get(id) ?? 0} />
					) : undefined,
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
	// (or archived first); a tab's tag or agent leaves nothing; the filtered
	// member has none in the period while others do; the filtered member has
	// none ever; nothing in the period (with the nearest day that has some,
	// and a way to jump there). The filters are the tabs' only: a card is
	// never narrowed.
	const noun = (kind: "work" | "ai") =>
		t(
			kind === "work"
				? "projectPage.blank.workNoun"
				: "projectPage.blank.aiNoun",
		);
	const blankState = (kind: "work" | "ai", filtered: boolean) => {
		const member = narrowed && filtered;
		const ever =
			kind === "work"
				? datesOfWork(workEver.data)
				: datesOfTokens(tokensEver.data);
		const hasEver =
			kind === "work"
				? (workEver.data?.entryCount ?? 0) > 0
				: (tokensEver.data?.agents.length ?? 0) > 0;
		if (!hasEver) return { state: "never" as const };
		if (filtered && (kind === "work" ? tag !== null : agentId !== null))
			return { state: "noMatch" as const };
		if (member) {
			const periodAll =
				kind === "work"
					? (workData?.entryCount ?? 0) > 0
					: (tokens.data?.agents.length ?? 0) > 0;
			if (periodAll) return { state: "member" as const };
		}
		const mine = member
			? kind === "work"
				? datesOfWork(workMemberEver.data)
				: datesOfTokens(tokensMemberEver.data)
			: ever;
		if (member && mine.length === 0) return { state: "memberNever" as const };
		const before = mine.filter((d) => d < range.from).sort();
		const after = mine.filter((d) => d > range.to).sort();
		const target = before.at(-1) ?? after[0];
		return { state: "period" as const, target, ended: before.length > 0 };
	};
	const jumpTo = (date: string) =>
		setPeriod({ from: shiftDays(date, -29), to: date });
	const clearFilter = {
		label: t("projectPage.blank.clearFilter"),
		onClick: clearFilters,
	};
	const blankCopy = (
		kind: "work" | "ai",
		size: "tab" | "card",
		// Whether the tab's filters apply: a tab's own copy, never a card's.
		filtered = size === "tab",
	): BlankCopy => {
		const b = blankState(kind, filtered);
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
			if (kind === "ai")
				return {
					title: t("projectPage.blank.aiNever"),
					text: t("projectPage.blank.aiNeverText"),
					items: [
						{
							text: t("projectPage.blank.connect"),
							action: {
								label: t("home.summary.connectGuide"),
								onClick: () =>
									window.open(
										captureGuideUrl(i18n.language, "connect"),
										"_blank",
										"noopener,noreferrer",
									),
							},
						},
						repos.length > 0
							? {
									done: true,
									text: t("projectPage.blank.reposLinked"),
									note: repos.join(", "),
								}
							: admin
								? {
										text: t("projectPage.blank.linkRepo"),
										action: {
											label: t("projectPage.blank.linkRepoAction"),
											onClick: () => navigate({ to: "/settings/integrations" }),
										},
									}
								: {
										text: t("projectPage.blank.linkRepo"),
										note: t("projectPage.blank.linkRepoAdmin"),
									},
					],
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
		if (b.state === "noMatch")
			return {
				title: t("projectPage.blank.noMatch", { noun: noun(kind) }),
				actions: [clearFilter],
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
		workQueryResult,
		tokens,
		workEver,
		tokensEver,
		...(narrowed ? [workMemberEver, tokensMemberEver] : []),
	];
	const failed = statQueries.some((q) => q.isError);
	const loaded = statQueries.every((q) => q.isSuccess);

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
		: workDaily.every((d) => d.minutes === 0);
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
		const full = blankCopy(dailyKind, "tab", false);
		const actions =
			blankState(dailyKind, false).state === "never" ? undefined : full.actions;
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
				<PeriodSelector value={period} onChange={setPeriod} />
			</div>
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
						totalNote={
							unknownSessions > 0 ? (
								<UnknownMark count={unknownSessions} />
							) : undefined
						}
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
					className="bg-background sticky z-[15] -mx-4 flex h-11 items-end gap-1 border-b px-4 md:-mx-8 md:px-8"
					style={{ top: PROJECT_TITLE_HEIGHT }}
				>
					{/* On a narrow screen the tabs scroll on their own, so Filter stays in
					    view. The 1px bottom padding keeps the selected tab's underline
					    (pulled over the row's divider) from being clipped. */}
					<div
						role="tablist"
						className="-mb-px flex min-w-0 items-end gap-1 overflow-x-auto overflow-y-hidden pb-px [scrollbar-width:none]"
					>
						{(["work", "ai", "gh"] as const).map((key) => (
							<button
								key={key}
								type="button"
								role="tab"
								aria-selected={tab === key}
								onClick={() => {
									if (key === tab) return;
									// One panel at a time: the entry panel (the work tab's)
									// closes; the session panel goes with the sessions tab.
									closeView();
									setTab(key);
									setTag(null);
									setAgentId(null);
								}}
								className={cn(
									"-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors",
									tab === key
										? "border-foreground text-foreground"
										: "text-muted-foreground hover:text-foreground border-transparent",
								)}
							>
								{t(`projectPage.tabs.${key}`)}
								{tabCounts[key] !== undefined && (
									<CountPill count={tabCounts[key]} selected={tab === key} />
								)}
							</button>
						))}
					</div>
					<div className="ml-auto flex items-center gap-2 self-center">
						<TabFilter activeCount={activeFilters} onClear={clearFilters}>
							<FilterSelect
								label={t("entries.filter.member")}
								value={userId ?? null}
								options={memberOptions}
								onChange={(v) => changeMember(v ?? undefined)}
							/>
							{tab === "work" && (
								<FilterSelect
									label={t("home.filter.tag")}
									value={tag}
									options={(tags.data ?? []).map((x) => ({
										value: x,
										label: x,
									}))}
									onChange={setTag}
								/>
							)}
							{tab === "ai" && (
								<FilterSelect
									label={t("home.filter.agent")}
									value={agentId}
									options={agentOptions}
									onChange={setAgentId}
									disabled={agentOptions.length === 0}
									hint={
										narrowed ? undefined : t("projectPage.filter.agentHint")
									}
								/>
							)}
						</TabFilter>
					</div>
				</div>
				{tab === "work" ? (
					<WorkTab
						scope={scope}
						person={person}
						stats={workTab}
						factsOf={factsOf}
						blank={loaded && <ProjectBlank {...blankCopy("work", "tab")} />}
					/>
				) : tab === "ai" ? (
					<AgentsTab
						scope={scope}
						person={person}
						order={tokensByMember.map((item) => item.key)}
						stats={tokensTab}
						factsOf={factsOf}
						blank={loaded && <ProjectBlank {...blankCopy("ai", "tab")} />}
					/>
				) : (
					<GithubTab
						projectId={project.id}
						from={range.from}
						to={range.to}
						userId={userId}
						instanceAdmin={Boolean(me.data?.user.isAdmin)}
						archived={archived}
						filterLabel={filterLabel}
						inPeriod={inPeriod}
						onJump={jumpTo}
						onClearFilter={clearFilters}
						personOf={person}
						onEditEntry={openEdit}
					/>
				)}
			</section>
		</div>
	);
}

/**
 * What a tab lists: the project's period, narrowed to a member, and to a tag
 * (the work tab) or an agent (the sessions tab).
 */
interface TabScope {
	workspaceId: string;
	projectId: string;
	from: string;
	to: string;
	userId?: string;
	tag?: string;
	agentId?: string;
}

type Person = (userId: string) => { name: string; imageUrl: string | null };

/** GitHub's facts on an issue or pull request, when known. */
type FactsOf = (ref: GithubIssueRef) => GithubItemFacts | null;

/** A tab's totals: the server's, for the member headings and day bands. */
interface StatsQuery<T> {
	data: T | undefined;
	isPending: boolean;
	isError: boolean;
	refetch: () => unknown;
}

/** The days in per-member-per-day buckets, newest first. */
const daysOf = (buckets: { date: string }[]) =>
	[...new Set(buckets.map((b) => b.date))].sort().reverse();

/** A tab's list failed to load: say so, with a way to try again. */
function LoadFailed({ onRetry }: { onRetry: () => void }) {
	const { t } = useTranslation();
	return (
		<div className="flex flex-col items-center gap-2 p-4 text-center">
			<p className="text-muted-foreground text-sm">{t("errors.generic")}</p>
			<Button variant="outline" size="sm" onClick={onRetry}>
				{t("projectPage.retry")}
			</Button>
		</div>
	);
}

/**
 * The work-entry tab: one column per member active in the period, most work
 * time first (the Work time card's order). Rows open the entry panel. The
 * totals and days are the server's, so entries load a page at a time as the
 * reader scrolls, each member on their own.
 */
function WorkTab({
	scope,
	person,
	stats,
	factsOf,
	blank,
}: {
	scope: TabScope;
	person: Person;
	stats: StatsQuery<WorkViews>;
	factsOf: FactsOf;
	blank: React.ReactNode;
}) {
	const { t } = useTranslation();
	const { openView } = useEntryDialog();
	const buckets = stats.data?.byUserDate ?? [];
	const on = new Map(buckets.map((b) => [`${b.userId} ${b.date}`, b]));
	const byUser = new Map((stats.data?.byUser ?? []).map((b) => [b.userId, b]));
	const members = [...byUser.keys()];
	const entries = useMemberPages({
		queryKey: [
			"work-entries",
			scope.workspaceId,
			"project",
			scope.projectId,
			{ from: scope.from, to: scope.to, userId: scope.userId, tag: scope.tag },
		],
		members,
		days: daysOf(buckets),
		countOf: (id, day) =>
			(day ? on.get(`${id} ${day}`) : byUser.get(id))?.entryCount ?? 0,
		dayOf: (entry: WorkEntry) => entry.entryDate,
		fetchPage: (id, offset, limit) =>
			api.listWorkEntries({
				workspaceId: scope.workspaceId,
				projectId: scope.projectId,
				userId: id,
				tag: scope.tag,
				from: scope.from,
				to: scope.to,
				limit,
				offset,
			}),
	});
	const columns: MemberColumn<WorkEntry>[] = members.map((id) => ({
		userId: id,
		...person(id),
		rows: entries.rowsOf(id),
	}));
	// ↑/↓ and the panel walk the columns one after another.
	const navEntries = columns.flatMap((c) => c.rows);
	const listRef = useRef<HTMLDivElement>(null);
	const { activeIndex } = useEntryRowNav(navEntries, listRef);
	const selectedKey = navEntries[activeIndex]?.id ?? null;
	const failed = stats.isError || entries.error;
	const loading =
		!failed &&
		(stats.isPending || (entries.shownDays.length === 0 && entries.more));

	return (
		<div ref={listRef}>
			{loading ? (
				<p className="text-muted-foreground p-4 text-center text-sm">
					{t("app.loading")}
				</p>
			) : failed ? (
				<LoadFailed
					onRetry={() => {
						stats.refetch();
						entries.retry();
					}}
				/>
			) : columns.length === 0 ? (
				blank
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
						const minutes = (day ? on.get(`${id} ${day}`) : byUser.get(id))
							?.minutes;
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
							factsOf={factsOf}
							selected={entry.id === selectedKey}
							onSelect={() => openView(entry)}
						/>
					)}
				/>
			)}
		</div>
	);
}

/**
 * The agents tab: one column per member active in the period — their
 * sessions on every agent, their bots' included — most tokens first (the
 * Tokens card's order). Rows open the shared session panel, read-only.
 */
function AgentsTab({
	scope,
	person,
	order,
	stats,
	factsOf,
	blank,
}: {
	scope: TabScope;
	person: Person;
	order: string[];
	stats: StatsQuery<TokenViews>;
	factsOf: FactsOf;
	blank: React.ReactNode;
}) {
	const { t } = useTranslation();
	const timezone = useUserTimezone();
	const buckets = stats.data?.byUserDate ?? [];
	const on = new Map(buckets.map((b) => [`${b.userId} ${b.date}`, b]));
	// A member's period: their days added up.
	const byUser = new Map<string, SessionTally>();
	for (const b of buckets) {
		const sum = byUser.get(b.userId) ?? {
			sessions: 0,
			unknownSessions: 0,
			inputTokens: 0,
			outputTokens: 0,
		};
		const tokens = tokensAcrossAgents(b.tokensByAgent);
		sum.sessions += b.sessions;
		sum.unknownSessions += b.unknownSessions;
		sum.inputTokens += tokens?.inputTokens ?? 0;
		sum.outputTokens += tokens?.outputTokens ?? 0;
		byUser.set(b.userId, sum);
	}
	const tallyOn = (id: string, day: string): SessionTally | undefined => {
		const b = on.get(`${id} ${day}`);
		const tokens = b && tokensAcrossAgents(b.tokensByAgent);
		return (
			b && {
				sessions: b.sessions,
				unknownSessions: b.unknownSessions,
				inputTokens: tokens?.inputTokens ?? 0,
				outputTokens: tokens?.outputTokens ?? 0,
			}
		);
	};
	// Most tokens first, then members whose usage is all unknown.
	const members = [
		...order.filter((id) => byUser.has(id)),
		...[...byUser.keys()].filter((id) => !order.includes(id)),
	];
	// A session counts on the day it started, in the viewer's timezone.
	const dayOf = (session: AgentSession) =>
		todayInTimezone(timezone, new Date(session.startedAt));
	const sessions = useMemberPages({
		queryKey: [
			"agent-sessions",
			scope.workspaceId,
			"project",
			scope.projectId,
			{
				from: scope.from,
				to: scope.to,
				userId: scope.userId,
				agentId: scope.agentId,
			},
			// Sessions fall on days in the viewer's timezone.
			timezone,
		],
		members,
		days: daysOf(buckets),
		countOf: (id, day) =>
			(day ? tallyOn(id, day) : byUser.get(id))?.sessions ?? 0,
		dayOf,
		fetchPage: (id, offset, limit) =>
			api.listAgentSessions({
				workspaceId: scope.workspaceId,
				projectId: scope.projectId,
				userId: id,
				agentId: scope.agentId,
				from: scope.from,
				to: scope.to,
				sort: "started",
				limit,
				offset,
			}),
	});
	const columns: MemberColumn<AgentSession>[] = members.map((id) => ({
		userId: id,
		...person(id),
		rows: sessions.rowsOf(id),
	}));
	const list = columns.flatMap((c) => c.rows);
	const [viewingId, setViewingId] = useState<string | null>(null);
	const index = list.findIndex((s) => s.id === viewingId);
	const viewing = index >= 0 ? list[index] : undefined;
	const listRef = useRef<HTMLDivElement>(null);
	const failed = stats.isError || sessions.error;
	const loading =
		!failed &&
		(stats.isPending || (sessions.shownDays.length === 0 && sessions.more));
	useListKeyboardNav({
		length: list.length,
		index,
		arrowKeys: index >= 0,
		onMove: (next) => {
			const session = list[next];
			if (session) setViewingId(session.id);
		},
		containerRef: listRef,
	});

	return (
		<>
			<div ref={listRef}>
				{loading ? (
					<p className="text-muted-foreground p-4 text-center text-sm">
						{t("app.loading")}
					</p>
				) : failed ? (
					<LoadFailed
						onRetry={() => {
							stats.refetch();
							sessions.retry();
						}}
					/>
				) : columns.length === 0 ? (
					blank
				) : (
					<MemberDays
						columns={columns}
						days={sessions.shownDays}
						more={sessions.more ? t("app.loading") : null}
						onNearEnd={sessions.setNear}
						dayOf={dayOf}
						keyOf={(session) => session.id}
						selectedKey={viewingId}
						empty={t("projectPage.noSessionsThisDay")}
						total={(id, day) => {
							const tally = day ? tallyOn(id, day) : byUser.get(id);
							return tally ? (
								<SessionsTotal tally={tally} level={day ? 2 : 1} />
							) : null;
						}}
						item={(session) => (
							<MemberSession
								session={session}
								factsOf={factsOf}
								selected={session.id === viewingId}
								onSelect={() => setViewingId(session.id)}
							/>
						)}
					/>
				)}
			</div>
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
					personOf={person}
					showEntryMember
				/>
			)}
		</>
	);
}

/** Some sessions of one member: how many, how many of unknown usage, and the known ones' tokens. */
interface SessionTally {
	sessions: number;
	unknownSessions: number;
	inputTokens: number;
	outputTokens: number;
}

/**
 * A member's sessions' tokens (input + output, with the split beside): their
 * heading (level 1) or a day band (level 2). These are one member's, so they
 * add up across their agents like the Tokens card. Unknown usage is left out
 * and counted, never added as 0.
 */
function SessionsTotal({
	tally,
	level,
}: {
	tally: SessionTally;
	level: 1 | 2;
}) {
	const { t } = useTranslation();
	const known = tally.sessions - tally.unknownSessions;
	return (
		<span className="flex items-baseline gap-2 whitespace-nowrap tabular-nums">
			<span
				className={cn(
					"text-foreground font-semibold",
					level === 1 ? "text-base" : "text-sm",
				)}
			>
				{known === 0 ? (
					<span className="text-muted-foreground">
						{t("agentSessions.unknown")}
					</span>
				) : (
					<span className="inline-flex items-center gap-1">
						{formatCompactNumber(tally.inputTokens + tally.outputTokens)}
						{tally.unknownSessions > 0 && (
							<UnknownMark count={tally.unknownSessions} />
						)}
					</span>
				)}
			</span>
			{known > 0 && (
				<TokenSplit
					totals={{
						inputTokens: tally.inputTokens,
						outputTokens: tally.outputTokens,
						cacheReadTokens: 0,
						cacheCreationTokens: 0,
						totalTokens: 0,
					}}
					className="text-[11px]"
				/>
			)}
		</span>
	);
}

/**
 * A session in its member's column: title and tokens, then its agent, the
 * member's bot, and its pull request or issue (or branch), with the split.
 */
function MemberSession({
	session,
	factsOf,
	selected,
	onSelect,
}: {
	session: AgentSession;
	factsOf: FactsOf;
	selected: boolean;
	onSelect: () => void;
}) {
	const { t } = useTranslation();
	const ref = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		if (selected) ref.current?.scrollIntoView({ block: "nearest" });
	}, [selected]);
	const totals = agentSessionTokenTotals(session.usage);
	const [githubRef] = distinctGithubRefs(session.refs ?? []);
	const branch = session.branches?.[0];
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
			<span className="flex items-baseline justify-between gap-3">
				<span
					className={cn(
						"min-w-0 truncate text-sm leading-snug",
						!session.title && "text-muted-foreground italic",
					)}
					title={session.title ?? undefined}
				>
					{session.title ?? t("agentSessions.untitled")}
				</span>
				<span className="text-muted-foreground shrink-0 text-sm tabular-nums">
					{totals
						? formatCompactNumber(headlineTokens(totals))
						: t("agentSessions.unknown")}
				</span>
			</span>
			<span className="mt-1.5 flex items-start gap-2">
				{/* Chips wrap to the next line rather than being cut at the column's edge. */}
				<span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
					<span className="text-muted-foreground inline-flex h-[22px] shrink-0 items-center gap-1 text-xs whitespace-nowrap">
						<AgentTypeIcon type={session.product} className="size-3" />
						{session.agent ? (
							<span className="truncate">
								{aiAgentDisplayName(session.agent)}
							</span>
						) : (
							t(`agentSessions.agents.${session.product}`)
						)}
					</span>
					{session.botName && (
						<span className="inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-px text-[11px] font-medium">
							<BotIcon aria-hidden className="size-3" />
							{session.botName}
						</span>
					)}
					{githubRef ? (
						<span className="min-w-0 shrink">
							<GithubRefChip issue={githubRef} item={factsOf(githubRef)} />
						</span>
					) : (
						branch &&
						!DEFAULT_BRANCHES.includes(branch) && (
							<span className="min-w-0" title={branch}>
								<Badge variant="secondary" className="max-w-full">
									<span className="truncate">{branch}</span>
								</Badge>
							</span>
						)
					)}
				</span>
				{totals && (
					<span className="flex h-[22px] shrink-0 items-center">
						<TokenSplit totals={totals} className="text-[11px]" />
					</span>
				)}
			</span>
		</button>
	);
}

// A session on the default branch says nothing about what it worked on.
const DEFAULT_BRANCHES = ["main", "master"];

/** A work entry in its member's column: what and how long, refs and tags. */
function MemberEntry({
	entry,
	factsOf,
	selected,
	onSelect,
}: {
	entry: WorkEntry;
	factsOf: FactsOf;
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
							item={factsOf(issue)}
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
