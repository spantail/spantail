import {
	type AgentSession,
	type AgentSessionProduct,
	type AgentSessionSummary,
	agentSessionProducts,
	agentSessionTokenTotals,
	formatAgentTime,
	resolveDateRange,
	todayInTimezone,
} from "@spantail/core";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { SparklesIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { AgentTypeIcon } from "@/components/agent-icon";
import { AgentSessionDetail } from "@/components/agent-session-detail";
import { AiAgentLabel } from "@/components/ai-agent-label";
import { BotLabel } from "@/components/bot-label";
import {
	type DashboardPeriod,
	PeriodSelector,
} from "@/components/dashboard/period-selector";
import { DockedPanel } from "@/components/docked-panel";
import { InfiniteSentinel } from "@/components/infinite-sentinel";
import { ProjectMarker } from "@/components/project-marker";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { useListKeyboardNav } from "@/hooks/use-list-keyboard-nav";
import { useProjects } from "@/hooks/use-projects";
import { useUserTimezone } from "@/hooks/use-user-timezone";
import { api } from "@/lib/api";
import { useDocumentTitle } from "@/lib/document-title";
import { formatClock, formatCompactNumber, formatDay } from "@/lib/format";
import { useWorkspace } from "@/lib/workspace";

const PAGE_SIZE = 50;
// Select values for "no filter".
const ALL = "all";

export const Route = createFileRoute("/_authed/w/$wsSlug/sessions")({
	component: AgentSessionsPage,
});

/**
 * The workspace's agent sessions the viewer can read, filtered by project,
 * agent, and period, with totals that never add an unknown quantity as 0 and
 * a docked read-only detail. Unclassified sessions are not listed here.
 */
function AgentSessionsPage() {
	const { t, i18n } = useTranslation();
	const { current } = useWorkspace();
	const workspaceId = current?.id;
	const timezone = useUserTimezone();
	const today = todayInTimezone(timezone);
	useDocumentTitle(
		current ? `${t("agentSessions.title")} | ${current.name}` : undefined,
	);

	const [period, setPeriod] = useState<DashboardPeriod>("last_30_days");
	const [projectId, setProjectId] = useState<string>(ALL);
	const [product, setProduct] = useState<string>(ALL);
	const range = resolveDateRange(period, timezone);
	const filter = {
		workspaceId: workspaceId as string,
		projectId: projectId === ALL ? undefined : projectId,
		product: product === ALL ? undefined : (product as AgentSessionProduct),
		from: range.from,
		to: range.to,
	};

	const projects = useProjects();
	const projectById = new Map((projects.data ?? []).map((p) => [p.id, p]));

	const summary = useQuery({
		queryKey: ["agent-session-summary", filter, timezone],
		queryFn: () => api.getAgentSessionSummary(filter),
		enabled: Boolean(workspaceId),
	});
	const sessions = useInfiniteQuery({
		queryKey: ["agent-sessions", filter, timezone],
		queryFn: ({ pageParam }) =>
			api.listAgentSessions({ ...filter, limit: PAGE_SIZE, offset: pageParam }),
		initialPageParam: 0,
		getNextPageParam: (lastPage, allPages) =>
			lastPage.length < PAGE_SIZE ? undefined : allPages.length * PAGE_SIZE,
		enabled: Boolean(workspaceId),
	});
	const list = useMemo(
		() => sessions.data?.pages.flat() ?? [],
		[sessions.data?.pages],
	);

	// The docked panel's session drives the list highlight while it is open;
	// otherwise j/k move a local highlight (as on the work-entry lists).
	const tableRef = useRef<HTMLDivElement>(null);
	const [localActive, setLocalActive] = useState(-1);
	const [viewing, setViewing] = useState<AgentSession | null>(null);
	const panelIndex = viewing ? list.findIndex((s) => s.id === viewing.id) : -1;
	const panelDrivesList = panelIndex >= 0;
	const active = panelDrivesList ? panelIndex : localActive;
	useEffect(() => {
		if (panelDrivesList) setLocalActive(panelIndex);
	}, [panelDrivesList, panelIndex]);
	useListKeyboardNav({
		length: list.length,
		index: active,
		arrowKeys: panelDrivesList,
		onMove: (next) => {
			const session = list[next];
			if (!session) return;
			if (panelDrivesList) setViewing(session);
			else setLocalActive(next);
		},
		onOpen: () => {
			const session = list[active];
			if (session) setViewing(session);
		},
		onReachEnd: () => {
			if (sessions.hasNextPage && !sessions.isFetchingNextPage)
				sessions.fetchNextPage();
		},
		containerRef: tableRef,
	});
	// A filter change rescopes the list: close the panel and drop the highlight.
	const rescope =
		<T,>(set: (v: T) => void) =>
		(value: T) => {
			setViewing(null);
			setLocalActive(-1);
			set(value);
		};

	if (!current) {
		return (
			<p className="text-muted-foreground p-4 text-sm">
				{t("workspace.empty.title")}
			</p>
		);
	}

	const unknown = t("agentSessions.unknown");
	return (
		<div className="flex flex-col gap-7">
			<div className="flex flex-wrap items-start justify-between gap-3">
				<h1 className="font-heading text-xl font-semibold tracking-tight">
					{t("agentSessions.title")}
				</h1>
				<PeriodSelector value={period} onChange={rescope(setPeriod)} />
			</div>

			<div className="flex flex-wrap gap-2">
				<Select value={projectId} onValueChange={rescope(setProjectId)}>
					<SelectTrigger
						className="w-48"
						aria-label={t("agentSessions.filter.project")}
					>
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value={ALL}>
							{t("agentSessions.filter.allProjects")}
						</SelectItem>
						{(projects.data ?? []).map((project) => (
							<SelectItem key={project.id} value={project.id}>
								{project.name}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
				<Select value={product} onValueChange={rescope(setProduct)}>
					<SelectTrigger
						className="w-48"
						aria-label={t("agentSessions.filter.product")}
					>
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value={ALL}>
							{t("agentSessions.filter.allProducts")}
						</SelectItem>
						{agentSessionProducts.map((type) => (
							<SelectItem key={type} value={type}>
								{t(`agentSessions.agents.${type}`)}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</div>

			{summary.data && <SummaryStrip summary={summary.data} />}

			{sessions.isPending ? (
				<p className="text-muted-foreground p-4 text-center text-sm">
					{t("app.loading")}
				</p>
			) : list.length === 0 ? (
				<div className="text-muted-foreground flex flex-col items-center gap-3 px-5 py-16 text-center">
					<span className="bg-muted flex size-12 items-center justify-center rounded-full">
						<SparklesIcon className="size-5" />
					</span>
					<p className="text-sm">{t("agentSessions.empty")}</p>
				</div>
			) : (
				<div ref={tableRef}>
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead>{t("agentSessions.column.date")}</TableHead>
								<TableHead className="w-full">
									{t("agentSessions.column.title")}
								</TableHead>
								<TableHead>{t("agentSessions.column.project")}</TableHead>
								<TableHead className="text-right">
									{t("agentSessions.column.agentTime")}
								</TableHead>
								<TableHead className="text-right">
									{t("agentSessions.column.tokens")}
								</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{list.map((session, index) => {
								const project = session.projectId
									? projectById.get(session.projectId)
									: undefined;
								const totals = agentSessionTokenTotals(session.usage);
								return (
									<TableRow
										key={session.id}
										data-nav-index={index}
										data-nav-active={active === index ? "" : undefined}
										className="group data-[nav-active]:bg-muted relative cursor-pointer"
									>
										<TableCell className="whitespace-nowrap">
											<div>
												{formatDay(
													todayInTimezone(
														timezone,
														new Date(session.startedAt),
													),
													i18n.language,
													{ now: today },
												)}
											</div>
											<div className="text-muted-foreground text-xs tabular-nums">
												{formatClock(session.startedAt, timezone)}–
												{session.endedAt
													? formatClock(session.endedAt, timezone)
													: ""}
											</div>
										</TableCell>
										<TableCell className="whitespace-normal break-words">
											{/* The button's stretched overlay makes the whole row open
											    the detail while staying keyboard-accessible. */}
											<button
												type="button"
												onClick={() => setViewing(session)}
												className="flex items-center gap-2 text-left before:absolute before:inset-0 before:content-['']"
											>
												<AgentTypeIcon
													type={session.product}
													className="text-muted-foreground size-3.5 shrink-0"
												/>
												{session.title ? (
													<span className="min-w-0 break-words underline-offset-4 group-hover:underline">
														{session.title}
													</span>
												) : (
													<span className="text-muted-foreground">
														{t("agentSessions.untitled")}
													</span>
												)}
											</button>
											{(session.agent || session.botName) && (
												<span className="text-muted-foreground mt-0.5 flex min-w-0 items-center gap-3 text-xs">
													{session.agent && (
														<AiAgentLabel agent={session.agent} />
													)}
													{session.botName && (
														<BotLabel name={session.botName} />
													)}
												</span>
											)}
										</TableCell>
										<TableCell className="whitespace-nowrap">
											<span className="flex items-center gap-1.5">
												{project && (
													<ProjectMarker
														hue={project.hue}
														symbol={project.symbol}
														size={12}
													/>
												)}
												{project?.name ?? t("agentSessions.detail.noProject")}
											</span>
										</TableCell>
										<TableCell className="text-right whitespace-nowrap tabular-nums">
											{session.agentTimeMs === null
												? unknown
												: formatAgentTime(session.agentTimeMs)}
										</TableCell>
										<TableCell className="text-muted-foreground text-right whitespace-nowrap tabular-nums">
											{totals
												? formatCompactNumber(totals.totalTokens)
												: unknown}
										</TableCell>
									</TableRow>
								);
							})}
						</TableBody>
					</Table>
					<InfiniteSentinel
						hasNextPage={Boolean(sessions.hasNextPage)}
						isFetchingNextPage={sessions.isFetchingNextPage}
						fetchNextPage={sessions.fetchNextPage}
					/>
				</div>
			)}

			{viewing && (
				<DockedPanel
					title={viewing.title ?? t("agentSessions.untitled")}
					index={panelIndex}
					total={list.length}
					onPrev={
						panelIndex > 0
							? () => setViewing(list[panelIndex - 1] ?? null)
							: undefined
					}
					onNext={
						panelIndex >= 0 && panelIndex < list.length - 1
							? () => setViewing(list[panelIndex + 1] ?? null)
							: undefined
					}
					onClose={() => setViewing(null)}
					labels={{
						prev: t("agents.panel.prevSession"),
						next: t("agents.panel.nextSession"),
						close: t("agents.panel.close"),
						resize: t("agents.panel.resize"),
						moveHint: t("agents.panel.moveHint"),
					}}
				>
					<AgentSessionDetail
						session={viewing}
						project={
							viewing.projectId ? projectById.get(viewing.projectId) : undefined
						}
						timezone={timezone}
					/>
				</DockedPanel>
			)}
		</div>
	);
}

/**
 * The period's totals. Each sums only the sessions whose quantity is known and
 * says how many were unknown; with none known it reads "Unknown", never 0.
 */
function SummaryStrip({ summary }: { summary: AgentSessionSummary }) {
	const { t } = useTranslation();
	const unknown = t("agentSessions.unknown");
	return (
		<div className="bg-muted/40 grid grid-cols-3 divide-x rounded-xl border p-4">
			<SummaryStat
				label={t("agentSessions.summary.sessions")}
				value={String(summary.sessionCount)}
			/>
			<SummaryStat
				label={t("agentSessions.summary.agentTime")}
				value={
					summary.agentTimeMs === null
						? unknown
						: formatAgentTime(summary.agentTimeMs)
				}
				note={
					summary.agentTimeMs !== null && summary.unknownAgentTimeCount > 0
						? t("agentSessions.summary.unknownCount", {
								count: summary.unknownAgentTimeCount,
							})
						: undefined
				}
			/>
			<SummaryStat
				label={t("agentSessions.summary.tokens")}
				value={
					summary.tokens === null
						? unknown
						: formatCompactNumber(summary.tokens.totalTokens)
				}
				note={
					summary.tokens !== null && summary.unknownTokensCount > 0
						? t("agentSessions.summary.unknownCount", {
								count: summary.unknownTokensCount,
							})
						: undefined
				}
			/>
		</div>
	);
}

function SummaryStat({
	label,
	value,
	note,
}: {
	label: string;
	value: string;
	note?: string;
}) {
	return (
		<div className="flex flex-col gap-0.5 px-4 first:pl-0 last:pr-0">
			<p className="text-muted-foreground text-[11px] font-medium tracking-wider uppercase">
				{label}
			</p>
			<p className="font-heading text-xl font-semibold tabular-nums">{value}</p>
			{note && <p className="text-muted-foreground text-xs">{note}</p>}
		</div>
	);
}
