import {
	type AbsoluteDateRange,
	type AiAgentSummary,
	type Project,
	resolveDateRange,
	shiftDays,
	todayInTimezone,
} from "@spantail/core";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
	BotIcon,
	ChevronRightIcon,
	LayoutDashboardIcon,
	ShapesIcon,
	SparklesIcon,
} from "lucide-react";
import { createContext, useContext, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import {
	AgentActivityCard,
	tokensByAgent,
} from "@/components/agent-activity-card";
import { AiAgentLabel } from "@/components/ai-agent-label";
import {
	type DashboardPeriod,
	type HomePeriod,
	PeriodSelector,
} from "@/components/dashboard/period-selector";
import { captureGuideUrl } from "@/components/home/capture-guide";
import { ProjectIcon } from "@/components/project-icon";
import { WorkspaceAvatar } from "@/components/workspace-avatar";
import { useAiAgents } from "@/hooks/use-ai-agents";
import { useProjectsById } from "@/hooks/use-projects";
import { useUserTimezone } from "@/hooks/use-user-timezone";
import { api } from "@/lib/api";
import { formatDay } from "@/lib/format";
import { type AgentActivityRow, activityRows } from "@/lib/session-summary";
import { useWorkspace } from "@/lib/workspace";

interface PeriodState {
	period: DashboardPeriod;
	setPeriod: (period: DashboardPeriod) => void;
}

const PeriodContext = createContext<PeriodState | null>(null);

/**
 * The Agent activity shell's period, kept while moving between its pages
 * (the dashboard and the drill-downs).
 */
export function ActivityPeriodProvider({
	children,
}: {
	children: React.ReactNode;
}) {
	const [period, setPeriod] = useState<DashboardPeriod>("last_30_days");
	return (
		<PeriodContext.Provider value={{ period, setPeriod }}>
			{children}
		</PeriodContext.Provider>
	);
}

/** The shell's period, resolved in the viewer's timezone. */
export function useActivityPeriod(): PeriodState & {
	range: AbsoluteDateRange;
} {
	const state = useContext(PeriodContext);
	if (!state) throw new Error("useActivityPeriod needs ActivityPeriodProvider");
	const timezone = useUserTimezone();
	return { ...state, range: resolveDateRange(state.period, timezone) };
}

/**
 * The caller's own token rows for the shell's period, with their agents: all
 * their sessions (Other and every workspace) summarized per destination,
 * project, bot, and day, each with its tokens per agent.
 */
export function useAgentActivity() {
	const { range } = useActivityPeriod();
	const timezone = useUserTimezone();
	const query = useQuery({
		queryKey: ["agent-session-summary", "mine", range, timezone],
		queryFn: () =>
			api.getAgentSessionSummary({
				scope: "mine",
				...range,
				groupBy: ["workspace", "project", "bot", "date"],
			}),
	});
	const agents = new Map<string, AiAgentSummary>(
		(query.data?.agents ?? []).map((agent) => [agent.id, agent]),
	);
	const rows = useMemo(
		() => (query.data ? activityRows(query.data) : []),
		[query.data],
	);
	return { query, agents, rows, range };
}

/** A workspace's name, or "Other" for null. */
export function useDestinationName() {
	const { t } = useTranslation();
	const { workspaces } = useWorkspace();
	return (id: string | null) =>
		id === null
			? t("agentActivity.other")
			: (workspaces.find((ws) => ws.id === id)?.name ?? id);
}

const chip = "bg-muted text-foreground rounded px-1.5 py-0.5";

// A chip with a faint wash of its project's or workspace's color: `--tint-h`
// is the hue and `--tint-c` the color's chroma, so a neutral workspace (and
// Other, which keeps `chip`) stays grey. Light in the light theme, dark in the
// dark one, so the text keeps its contrast.
const tintedChip =
	"text-foreground rounded px-1.5 py-0.5 bg-[oklch(0.975_calc(var(--tint-c)*0.12)_var(--tint-h))] dark:bg-[oklch(0.27_calc(var(--tint-c)*0.18)_var(--tint-h))]";

/** Tint variables for a project's hue (the chroma of its marker color). */
const projectTint = (hue: number) =>
	({ "--tint-h": hue, "--tint-c": 0.17 }) as React.CSSProperties;

// A workspace chip takes its accent through [data-accent], which sets `--th`
// and `--brand-c` on the chip itself.
const workspaceTint = {
	"--tint-h": "var(--th)",
	"--tint-c": "var(--brand-c)",
} as React.CSSProperties;

interface SectionProps {
	rows: AgentActivityRow[];
	agents: Map<string, AiAgentSummary>;
	range: AbsoluteDateRange;
	/**
	 * What an agent or bot card's chips name, one level below the page: the
	 * workspaces (and Other) on the dashboard and an agent's or bot's page, the
	 * projects on a workspace's page, nothing on Other's.
	 */
	chips?: "destinations" | "projects" | "none";
	/** Off on an agent's page, whose cards would only repeat the agent. */
	showAgent?: boolean;
}

function Section({
	title,
	aside,
	children,
}: {
	title: string;
	aside?: React.ReactNode;
	children: React.ReactNode;
}) {
	return (
		<section className="flex flex-col gap-3">
			<div className="flex items-center justify-between gap-3">
				<h2 className="font-heading text-base font-semibold tracking-tight">
					{title}
				</h2>
				{aside}
			</div>
			<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
		</section>
	);
}

// The title link covers its whole card (a stretched link), so the card is the
// drill-down target while the agent picker above it stays usable.
const titleLink =
	"flex min-w-0 items-center gap-2 underline-offset-4 hover:underline after:absolute after:inset-0 after:rounded-xl after:content-['']";

/**
 * One card per workspace the rows were active in (membership order), then
 * Other; each title leads to that workspace's drill-down.
 */
export function WorkspaceCards({
	rows,
	agents,
	range,
	showAgent = true,
}: SectionProps) {
	const { t } = useTranslation();
	const { workspaces } = useWorkspace();
	const projectById = useProjectsById(
		rows.flatMap((row) => (row.workspaceId ? [row.workspaceId] : [])),
	);
	// The projects a workspace was active in, in the order of its projects.
	const projectsFooter = (wsRows: AgentActivityRow[]): React.ReactNode => {
		const ids = new Set(wsRows.map((row) => row.projectId));
		const active = [...projectById.values()].filter((p) => ids.has(p.id));
		return (
			active.length > 0 &&
			active.map((project) => (
				<span
					key={project.id}
					className={`${tintedChip} flex items-center gap-1`}
					style={projectTint(project.hue)}
				>
					<ProjectIcon project={project} size={12} />
					{project.name}
				</span>
			))
		);
	};
	const cards = [
		...workspaces.map((ws) => ({
			key: ws.id,
			title: (
				<Link
					to="/activity/w/$workspaceId"
					params={{ workspaceId: ws.id }}
					className={titleLink}
				>
					<WorkspaceAvatar
						name={ws.name}
						logoUrl={ws.logoUrl}
						className="size-5 rounded text-[10px]"
					/>
					<span className="truncate">{ws.name}</span>
				</Link>
			),
			rows: rows.filter((row) => row.workspaceId === ws.id),
			footer: projectsFooter(rows.filter((row) => row.workspaceId === ws.id)),
		})),
		{
			key: "other",
			title: (
				<Link to="/activity/other" className={titleLink}>
					<ShapesIcon aria-hidden className="text-muted-foreground size-4" />
					<span className="truncate">{t("agentActivity.other")}</span>
				</Link>
			),
			rows: rows.filter((row) => row.workspaceId === null),
			footer: null,
		},
	].filter((card) => card.rows.length > 0);
	if (cards.length === 0) return null;
	return (
		<Section title={t("agentActivity.sections.workspaces")}>
			{cards.map((card) => (
				<AgentActivityCard
					key={card.key}
					title={card.title}
					tokens={tokensByAgent(card.rows, agents)}
					showAgent={showAgent}
					footer={card.footer}
					from={range.from}
					to={range.to}
				/>
			))}
		</Section>
	);
}

/**
 * One card per project of the workspace the rows were active in, most tokens
 * first (an order only; tokens are shown per agent), then "No project" when
 * some sessions have none; each leads to that project's page.
 */
export function ProjectCards({
	workspaceId,
	rows,
	agents,
	range,
}: SectionProps & { workspaceId: string }) {
	const { t } = useTranslation();
	const projectById = useProjectsById([workspaceId]);
	const ordered = byTokens(rows, (row) => row.projectId);
	const projectIds = ordered.filter(
		(id): id is string => id !== null && projectById.has(id),
	);
	const cards = [
		...projectIds.map((id) => {
			const project = projectById.get(id) as Project;
			return {
				key: id as string | null,
				title: (
					<Link
						to="/activity/w/$workspaceId/p/$projectId"
						params={{ workspaceId, projectId: id }}
						className={titleLink}
					>
						<ProjectIcon project={project} size={16} />
						<span className="truncate">{project.name}</span>
					</Link>
				),
			};
		}),
		...(ordered.includes(null)
			? [
					{
						key: null,
						title: (
							<Link
								to="/activity/w/$workspaceId/no-project"
								params={{ workspaceId }}
								className={titleLink}
							>
								<span className="truncate">
									{t("agentSessions.detail.noProject")}
								</span>
							</Link>
						),
					},
				]
			: []),
	];
	if (cards.length === 0) return null;
	return (
		<Section title={t("agentActivity.sections.projects")}>
			{cards.map((card) => (
				<AgentActivityCard
					key={card.key ?? "none"}
					title={card.title}
					tokens={tokensByAgent(
						rows.filter((row) => row.projectId === card.key),
						agents,
					)}
					from={range.from}
					to={range.to}
				/>
			))}
		</Section>
	);
}

// Chips a card's footer fits on one line before folding the rest into "+N".
const MAX_CHIPS = 3;

/**
 * The keys of the rows, most input plus output tokens first — an order only;
 * tokens are shown per agent.
 */
function byTokens<K>(
	rows: AgentActivityRow[],
	key: (row: AgentActivityRow) => K,
): K[] {
	const tokens = new Map<K, number>();
	for (const row of rows) {
		const sum = (row.inputTokens ?? 0) + (row.outputTokens ?? 0);
		tokens.set(key(row), (tokens.get(key(row)) ?? 0) + sum);
	}
	return [...tokens.entries()].sort(([, a], [, b]) => b - a).map(([k]) => k);
}

/**
 * The projects the rows (of one workspace) were active in, most tokens first,
 * the rest folded into "+N"; "No project" for sessions without one.
 */
function ProjectChips({ rows }: { rows: AgentActivityRow[] }) {
	const { t } = useTranslation();
	const projectById = useProjectsById(
		rows.flatMap((row) => (row.workspaceId ? [row.workspaceId] : [])),
	);
	const ordered = byTokens(rows, (row) => row.projectId).filter(
		(id) => id === null || projectById.has(id),
	);
	const shown = ordered.slice(0, MAX_CHIPS);
	const rest = ordered.length - shown.length;
	return (
		<>
			{shown.map((id) => {
				const project = id ? projectById.get(id) : undefined;
				return project ? (
					<span
						key={project.id}
						className={`${tintedChip} flex max-w-40 items-center gap-1`}
						style={projectTint(project.hue)}
					>
						<ProjectIcon project={project} size={12} />
						<span className="truncate">{project.name}</span>
					</span>
				) : (
					<span key="none" className={chip}>
						{t("agentSessions.detail.noProject")}
					</span>
				);
			})}
			{rest > 0 && (
				<span className={chip}>
					{t("agentActivity.moreDestinations", { count: rest })}
				</span>
			)}
		</>
	);
}

/** An agent's or bot card's chip row for the given rows. */
function CardChips({
	rows,
	chips,
}: {
	rows: AgentActivityRow[];
	chips: "destinations" | "projects";
}) {
	return chips === "projects" ? (
		<ProjectChips rows={rows} />
	) : (
		<DestinationChips rows={rows} />
	);
}

/**
 * The workspaces (and Other) the rows were active in, most tokens first, the
 * rest folded into "+N". Tells apart agents and bots by where they work —
 * for example a seat added per workspace.
 */
function DestinationChips({ rows }: { rows: AgentActivityRow[] }) {
	const { t } = useTranslation();
	const { workspaces } = useWorkspace();
	const destinationName = useDestinationName();
	const ordered = byTokens(rows, (row) => row.workspaceId);
	const shown = ordered.slice(0, MAX_CHIPS);
	const rest = ordered.length - shown.length;
	return (
		<>
			{shown.map((id) => {
				const ws = id ? workspaces.find((w) => w.id === id) : undefined;
				return (
					<span
						key={id ?? "other"}
						data-accent={
							id === null ? undefined : (ws?.accentColor ?? "neutral")
						}
						className={`${id === null ? chip : tintedChip} flex max-w-40 items-center gap-1`}
						style={id === null ? undefined : workspaceTint}
					>
						{id === null ? (
							<ShapesIcon
								aria-hidden
								className="text-muted-foreground size-3 shrink-0"
							/>
						) : (
							<WorkspaceAvatar
								name={ws?.name ?? id}
								logoUrl={ws?.logoUrl}
								className="size-3.5 shrink-0 rounded-sm text-[8px]"
							/>
						)}
						<span className="truncate">{destinationName(id)}</span>
					</span>
				);
			})}
			{rest > 0 && (
				<span className={chip}>
					{t("agentActivity.moreDestinations", { count: rest })}
				</span>
			)}
		</>
	);
}

/**
 * One card per agent, with the workspaces it was active in (Other included);
 * each leads to that agent's drill-down.
 */
export function AgentCards({
	rows,
	agents,
	range,
	chips = "destinations",
}: SectionProps) {
	const { t } = useTranslation();
	const entries = tokensByAgent(rows, agents);
	if (entries.length === 0) return null;
	return (
		<Section title={t("agentActivity.sections.agents")}>
			{entries.map((entry) => (
				<AgentActivityCard
					key={entry.agent.id}
					title={
						<Link
							to="/activity/agents/$agentId"
							params={{ agentId: entry.agent.id }}
							className={titleLink}
						>
							<AiAgentLabel agent={entry.agent} />
						</Link>
					}
					tokens={[entry]}
					showAgent={false}
					footer={
						chips !== "none" && (
							<CardChips
								rows={rows.filter((row) => row.agentId === entry.agent.id)}
								chips={chips}
							/>
						)
					}
					from={range.from}
					to={range.to}
				/>
			))}
		</Section>
	);
}

/** The bots the rows name, in name order. */
export function botNames(rows: AgentActivityRow[], locale: string): string[] {
	return [
		...new Set(rows.flatMap((row) => (row.botName ? [row.botName] : []))),
	].sort((a, b) => a.localeCompare(b, locale));
}

/**
 * One card per bot, with the workspaces it was active in (Other included);
 * each leads to that bot's drill-down.
 */
export function BotCards({
	rows,
	agents,
	range,
	chips = "destinations",
	showAgent = true,
}: SectionProps) {
	const { t, i18n } = useTranslation();
	const names = botNames(rows, i18n.language);
	if (names.length === 0) return null;
	return (
		<Section title={t("agentActivity.sections.bots")}>
			{names.map((name) => {
				const botRows = rows.filter((row) => row.botName === name);
				return (
					<AgentActivityCard
						key={name}
						title={
							<Link
								to="/activity/bots/$botName"
								params={{ botName: name }}
								className={titleLink}
							>
								<BotIcon aria-hidden className="text-muted-foreground size-4" />
								<span className="truncate">{name}</span>
							</Link>
						}
						tokens={tokensByAgent(botRows, agents)}
						showAgent={showAgent}
						footer={
							chips !== "none" && <CardChips rows={botRows} chips={chips} />
						}
						from={range.from}
						to={range.to}
					/>
				);
			})}
		</Section>
	);
}

// The 30-day default first, then the single days, then calendar weeks and months.
const ACTIVITY_PERIODS: readonly HomePeriod[] = [
	"last_30_days",
	"today",
	"yesterday",
	"this_week",
	"last_week",
	"this_month",
	"last_month",
];

/** A page title with the shell's period picker. */
export function ActivityHeading({
	title,
	period: showPeriod = true,
}: {
	title: React.ReactNode;
	/** Off while there is no activity to pick a period of. */
	period?: boolean;
}) {
	const { i18n } = useTranslation();
	const { period, setPeriod } = useActivityPeriod();
	const today = todayInTimezone(useUserTimezone());
	return (
		<div className="flex flex-wrap items-start justify-between gap-3">
			<div className="flex min-w-0 flex-col gap-1">
				<h1 className="font-heading flex min-w-0 items-center gap-2 text-xl font-semibold tracking-tight">
					{title}
				</h1>
				<p className="text-muted-foreground text-sm">
					{formatDay(today, i18n.language, { now: today })}
				</p>
			</div>
			{showPeriod && (
				<PeriodSelector
					value={period}
					onChange={setPeriod}
					presets={ACTIVITY_PERIODS}
				/>
			)}
		</div>
	);
}

/** Loading, error, and empty states around a page's sections. */
export function ActivityBody({
	query,
	empty,
	firstRun,
	children,
}: {
	query: { isPending: boolean; isError: boolean };
	empty: boolean;
	/** Shown instead of how to connect while the caller has no agent yet. */
	firstRun?: React.ReactNode;
	children: React.ReactNode;
}) {
	const { t, i18n } = useTranslation();
	const agents = useAiAgents();
	if (query.isPending) {
		return (
			<p className="text-muted-foreground p-4 text-center text-sm">
				{t("app.loading")}
			</p>
		);
	}
	if (query.isError) {
		return (
			<p className="text-destructive p-4 text-center text-sm">
				{t("errors.generic")}
			</p>
		);
	}
	if (empty) {
		if (agents.isPending) {
			return (
				<p className="text-muted-foreground p-4 text-center text-sm">
					{t("app.loading")}
				</p>
			);
		}
		// Never connected: how to connect, as on Home. Connected: only that the
		// period is empty.
		if ((agents.data?.length ?? 0) === 0) {
			if (firstRun) return firstRun;
			return (
				<div className="text-muted-foreground flex flex-col items-center gap-3 px-5 py-16 text-center">
					<span className="bg-muted flex size-12 items-center justify-center rounded-full">
						<SparklesIcon className="size-5" />
					</span>
					<p className="text-sm">{t("home.summary.connect")}</p>
					<a
						href={captureGuideUrl(i18n.language, "connect")}
						target="_blank"
						rel="noopener noreferrer"
						className="text-foreground inline-flex items-center gap-0.5 text-sm font-medium underline underline-offset-4"
					>
						{t("home.summary.connectGuide")}
						<ChevronRightIcon className="size-3.5" />
					</a>
				</div>
			);
		}
		return (
			<p className="text-muted-foreground py-16 text-center text-sm">
				{t("home.summary.noSessions")}
			</p>
		);
	}
	return children;
}

/**
 * The dashboard before the caller's first agent: what the page is, how to
 * connect (as on Home), and example cards of what it will show.
 */
export function ActivityFirstRun() {
	const { t, i18n } = useTranslation();
	const { range } = useActivityPeriod();
	return (
		<>
			<div className="bg-card flex flex-col items-center gap-4 rounded-xl border px-6 py-10 text-center">
				<span className="bg-muted text-muted-foreground flex size-11 items-center justify-center rounded-xl">
					<LayoutDashboardIcon aria-hidden className="size-5" />
				</span>
				<div className="flex max-w-md flex-col gap-1.5">
					<h2 className="font-heading text-base font-semibold">
						{t("agentActivity.firstRun")}
					</h2>
					<p className="text-muted-foreground text-sm">
						{t("home.summary.connect")}
					</p>
				</div>
				<a
					href={captureGuideUrl(i18n.language, "connect")}
					target="_blank"
					rel="noopener noreferrer"
					className="inline-flex items-center gap-0.5 text-sm font-medium underline underline-offset-4"
				>
					{t("home.summary.connectGuide")}
					<ChevronRightIcon className="size-3.5" />
				</a>
			</div>
			<SampleCards range={range} />
		</>
	);
}

// Example names only. The agents are named as real ones are, without a plan;
// their ids are picked to give them two distinct colors (`aiAgentColor`).
const SAMPLE_AGENTS: AiAgentSummary[] = [
	{
		id: "ct",
		product: "claude_code",
		kind: "seat",
		name: null,
		ordinal: null,
	},
	{
		id: "ea",
		product: "codex",
		kind: "seat",
		name: null,
		ordinal: null,
	},
];
const SAMPLE_WORKSPACES = [
	{
		id: "acme",
		name: "Acme",
		accent: "blue",
		projects: [
			{ name: "web-app", hue: 200 },
			{ name: "api", hue: 300 },
		],
	},
	{
		id: "globex",
		name: "Globex",
		accent: "violet",
		projects: [{ name: "mobile", hue: 30 }],
	},
	{
		id: "initech",
		name: "Initech",
		accent: "teal",
		projects: [{ name: "billing", hue: 140 }],
	},
];
const SAMPLE_BOTS = ["build-bot", "review-bot", "docs-bot"];
// Agent, workspace, bot, and a scale for the made-up daily tokens.
const SAMPLE_SERIES: Array<[string, string, string | null, number]> = [
	["ct", "acme", null, 1.6],
	["ea", "acme", null, 0.6],
	["ct", "globex", null, 0.9],
	["ea", "initech", null, 0.8],
	["ct", "acme", "build-bot", 0.7],
	["ea", "acme", "review-bot", 0.4],
	["ea", "globex", "review-bot", 0.3],
	["ct", "initech", "docs-bot", 0.5],
	["ea", "initech", "docs-bot", 0.3],
];

function sampleRows(range: AbsoluteDateRange): AgentActivityRow[] {
	const rows: AgentActivityRow[] = [];
	for (const [agentId, workspaceId, botName, scale] of SAMPLE_SERIES) {
		let i = 0;
		for (let date = range.from; date <= range.to; date = shiftDays(date, 1)) {
			const weekend = i % 7 === 5 || i % 7 === 6;
			const input = Math.round(
				(Math.sin(i * 0.7 + scale * 3) + 1.3) *
					26000 *
					scale *
					(weekend ? 0.35 : 1),
			);
			rows.push({
				workspaceId,
				projectId: null,
				agentId,
				botName,
				date,
				inputTokens: input,
				outputTokens: Math.round(input * 0.16),
				unknownTokens: false,
			});
			i++;
		}
	}
	return rows;
}

function SampleWorkspaceChips({ ids }: { ids: string[] }) {
	return SAMPLE_WORKSPACES.filter((ws) => ids.includes(ws.id)).map((ws) => (
		<span
			key={ws.id}
			data-accent={ws.accent}
			className={`${tintedChip} flex max-w-40 items-center gap-1`}
			style={workspaceTint}
		>
			<WorkspaceAvatar
				name={ws.name}
				className="size-3.5 shrink-0 rounded-sm text-[8px]"
			/>
			<span className="truncate">{ws.name}</span>
		</span>
	));
}

/**
 * Example workspace, agent, and bot cards, dimmed and inert, built from the
 * real cards so they show what the dashboard will.
 */
function SampleCards({ range }: { range: AbsoluteDateRange }) {
	const { t } = useTranslation();
	const rows = sampleRows(range);
	const agents = new Map(SAMPLE_AGENTS.map((agent) => [agent.id, agent]));
	const workspacesOf = (sub: AgentActivityRow[]) => [
		...new Set(
			sub.flatMap((row) => (row.workspaceId ? [row.workspaceId] : [])),
		),
	];
	return (
		<div
			aria-hidden
			inert
			className="pointer-events-none flex flex-col gap-8 opacity-50 select-none"
		>
			<Section
				title={t("agentActivity.sections.workspaces")}
				aside={
					<span className="text-muted-foreground text-xs font-medium">
						{t("agentActivity.example")}
					</span>
				}
			>
				{SAMPLE_WORKSPACES.map((ws) => (
					<AgentActivityCard
						key={ws.id}
						title={
							<span
								data-accent={ws.accent}
								className="flex min-w-0 items-center gap-2"
							>
								<WorkspaceAvatar
									name={ws.name}
									className="size-5 rounded text-[10px]"
								/>
								<span className="truncate">{ws.name}</span>
							</span>
						}
						tokens={tokensByAgent(
							rows.filter((row) => row.workspaceId === ws.id),
							agents,
						)}
						footer={ws.projects.map((project) => (
							<span
								key={project.name}
								className={`${tintedChip} flex items-center gap-1`}
								style={projectTint(project.hue)}
							>
								<ProjectIcon project={project} size={12} />
								{project.name}
							</span>
						))}
						from={range.from}
						to={range.to}
					/>
				))}
			</Section>
			<Section title={t("agentActivity.sections.agents")}>
				{tokensByAgent(rows, agents).map((entry) => (
					<AgentActivityCard
						key={entry.agent.id}
						title={<AiAgentLabel agent={entry.agent} />}
						tokens={[entry]}
						showAgent={false}
						footer={
							<SampleWorkspaceChips
								ids={workspacesOf(
									rows.filter((row) => row.agentId === entry.agent.id),
								)}
							/>
						}
						from={range.from}
						to={range.to}
					/>
				))}
			</Section>
			<Section title={t("agentActivity.sections.bots")}>
				{SAMPLE_BOTS.map((name) => {
					const botRows = rows.filter((row) => row.botName === name);
					return (
						<AgentActivityCard
							key={name}
							title={
								<>
									<BotIcon
										aria-hidden
										className="text-muted-foreground size-4"
									/>
									<span className="truncate">{name}</span>
								</>
							}
							tokens={tokensByAgent(botRows, agents)}
							footer={<SampleWorkspaceChips ids={workspacesOf(botRows)} />}
							from={range.from}
							to={range.to}
						/>
					);
				})}
			</Section>
		</div>
	);
}
