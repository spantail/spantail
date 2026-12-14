import {
	type AgentSession,
	agentSessionTokenTotals,
	formatDuration,
	headlineTokens,
	type Project,
	todayInTimezone,
} from "@spantail/core";
import { useInfiniteQuery } from "@tanstack/react-query";
import { ClockIcon, GitBranchIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { AiAgentLabel } from "@/components/ai-agent-label";
import { BotLabel } from "@/components/bot-label";
import { DetailPanel } from "@/components/detail-panel";
import { useEntryDialog } from "@/components/entry-dialog";
import { distinctGithubRefs, GithubRefChip } from "@/components/github-refs";
import { TokenSplit } from "@/components/home/token-split";
import { InfiniteSentinel } from "@/components/infinite-sentinel";
import {
	COLUMN_HEADINGS_TOP,
	SlideFade,
	useSlidingColumns,
} from "@/components/project/member-days";
import { ProjectIcon } from "@/components/project-icon";
import { useAgentSessionLinks } from "@/hooks/use-activity-links";
import { useListKeyboardNav } from "@/hooks/use-list-keyboard-nav";
import { useToday } from "@/hooks/use-today";
import { api } from "@/lib/api";
import { formatClock, formatCompactNumber, formatDay } from "@/lib/format";
import type { TokenViews } from "@/lib/session-summary";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 50;

interface Scope {
	workspaceId: string;
	userId: string;
	projectId?: string;
	from: string;
	to: string;
}

/**
 * Home's agent view of the timeline: one column per agent, side by side, with
 * the user's own sessions in this workspace, most recent first, and a docked
 * read-only detail.
 * Each column heads with that agent's tokens, never added up across agents.
 * A row shows the work time of the entries it is linked to (the sum of their
 * durations) and its GitHub issues and pull requests — or its branch when it
 * has none.
 */
export function AgentTimeline({
	scope,
	agents,
	projects,
	timezone,
}: {
	scope: Scope;
	agents: TokenViews["agents"];
	projects: Project[];
	timezone: string;
}) {
	const { openEdit } = useEntryDialog();
	const projectById = new Map(projects.map((p) => [p.id, p]));
	// Each column's loaded sessions, so the keyboard and the panel walk them
	// all in order, column after column, as on the project page.
	const [loaded, setLoaded] = useState<Record<string, AgentSession[]>>({});
	const onLoaded = useCallback(
		(agentId: string, list: AgentSession[]) =>
			setLoaded((prev) => ({ ...prev, [agentId]: list })),
		[],
	);
	const lists = agents.map((row) => loaded[row.agent.id] ?? []);
	const list = lists.flat();
	const [viewingId, setViewingId] = useState<string | null>(null);
	const index = list.findIndex((s) => s.id === viewingId);
	const session = index >= 0 ? list[index] : undefined;
	const listRef = useRef<HTMLDivElement>(null);
	useListKeyboardNav({
		length: list.length,
		index,
		arrowKeys: index >= 0,
		onMove: (next) => {
			const row = list[next];
			if (row) setViewingId(row.id);
		},
		containerRef: listRef,
	});
	// Laid out like the project page's member columns.
	const slide = useSlidingColumns(agents.length, {
		key: viewingId,
		column: lists.findIndex((rows) => rows.some((s) => s.id === viewingId)),
	});
	const select = (row: AgentSession | undefined) =>
		row ? () => setViewingId(row.id) : undefined;

	return (
		<>
			{/* Every agent side by side, as on the project page: the columns
			    share the width, and when they do not fit they slide sideways. */}
			<div
				{...slide.handlers}
				className="relative -mx-2 overflow-x-clip px-2 pb-2 [contain:inline-size]"
			>
				<div
					ref={listRef}
					className="grid gap-x-6 transition-transform duration-100"
					style={slide.grid}
				>
					{agents.map((row, i) => (
						<AgentColumn
							key={row.agent.id}
							column={i}
							offset={lists.slice(0, i).reduce((n, l) => n + l.length, 0)}
							row={row}
							scope={scope}
							projectById={projectById}
							timezone={timezone}
							activeId={session?.id}
							onLoaded={onLoaded}
							onOpen={setViewingId}
						/>
					))}
				</div>
				{slide.faded && <SlideFade />}
			</div>
			{session && (
				<DetailPanel
					item={{ kind: "session", session }}
					index={index}
					total={list.length}
					onPrev={select(list[index - 1])}
					onNext={select(list[index + 1])}
					onClose={() => setViewingId(null)}
					onEditEntry={openEdit}
				/>
			)}
		</>
	);
}

function AgentColumn({
	column,
	offset,
	row,
	scope,
	projectById,
	timezone,
	activeId,
	onLoaded,
	onOpen,
}: {
	/** Its place among the columns, for bringing it into view. */
	column: number;
	/** How many sessions the columns before it hold: its first row's place in the keyboard's order. */
	offset: number;
	row: TokenViews["agents"][number];
	scope: Scope;
	projectById: Map<string, Project>;
	timezone: string;
	activeId: string | undefined;
	onLoaded: (agentId: string, list: AgentSession[]) => void;
	onOpen: (sessionId: string) => void;
}) {
	const { t, i18n } = useTranslation();
	const today = useToday();
	const filter = { ...scope, agentId: row.agent.id };
	const sessions = useInfiniteQuery({
		queryKey: ["agent-sessions", filter, timezone],
		queryFn: ({ pageParam }) =>
			api.listAgentSessions({ ...filter, limit: PAGE_SIZE, offset: pageParam }),
		initialPageParam: 0,
		getNextPageParam: (lastPage, allPages) =>
			lastPage.length < PAGE_SIZE ? undefined : allPages.length * PAGE_SIZE,
	});
	const list = sessions.data?.pages.flat() ?? [];
	const agentId = row.agent.id;
	useEffect(() => {
		onLoaded(agentId, sessions.data?.pages.flat() ?? []);
	}, [sessions.data, agentId, onLoaded]);
	const links = useAgentSessionLinks(
		scope.workspaceId,
		list.map((session) => session.id),
	);
	const unknown = t("agentSessions.unknown");

	return (
		<section data-column={column} className="flex min-w-0 flex-col">
			{/* A band with the agent's total tokens, pinned below the title and
			    tab rows while the column scrolls, as the project page's member
			    headings are. */}
			<header
				className="bg-background sticky z-10 py-2"
				style={{ top: COLUMN_HEADINGS_TOP }}
			>
				<div className="bg-muted/60 flex h-9 items-center justify-between gap-3 rounded-lg px-3">
					<AiAgentLabel agent={row.agent} className="text-sm font-semibold" />
					<span className="text-muted-foreground shrink-0 text-xs tabular-nums">
						{row.tokens ? (
							<Trans
								i18nKey="home.timeline.agentTokens"
								values={{
									value: formatCompactNumber(headlineTokens(row.tokens)),
								}}
								components={{
									b: <span className="text-foreground font-semibold" />,
								}}
							/>
						) : (
							unknown
						)}
					</span>
				</div>
			</header>
			{sessions.isPending ? (
				<p className="text-muted-foreground p-4 text-center text-sm">
					{t("app.loading")}
				</p>
			) : (
				<ul className="flex flex-col">
					{list.map((session, index) => {
						const project = session.projectId
							? projectById.get(session.projectId)
							: undefined;
						const totals = agentSessionTokenTotals(session.usage);
						const linkedEntries = links.get(session.id)?.workEntries ?? [];
						const workMinutes = linkedEntries.reduce(
							(sum, entry) => sum + entry.durationMinutes,
							0,
						);
						const refs = distinctGithubRefs(session.refs ?? []);
						const branch = session.branches?.[0];
						return (
							<li key={session.id} data-nav-index={offset + index}>
								<button
									type="button"
									onClick={() => onOpen(session.id)}
									className={cn(
										"hover:bg-muted/50 -mx-2 flex w-[calc(100%+1rem)] flex-col gap-1.5 rounded-lg px-2 py-3 text-left transition-colors",
										activeId === session.id && "bg-muted",
									)}
								>
									<span className="flex items-start justify-between gap-3">
										<span
											className={cn(
												"min-w-0 text-sm leading-snug break-words",
												!session.title && "text-muted-foreground italic",
											)}
										>
											{session.title ?? t("agentSessions.untitled")}
										</span>
										<span className="text-muted-foreground shrink-0 text-sm tabular-nums">
											{totals
												? formatCompactNumber(headlineTokens(totals))
												: unknown}
										</span>
									</span>
									<span className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
										<span className="tabular-nums">
											{formatDay(
												todayInTimezone(timezone, new Date(session.startedAt)),
												i18n.language,
												{ now: today, weekday: "none" },
											)}{" "}
											{formatClock(session.startedAt, timezone)}
										</span>
										<span className="inline-flex items-center gap-1.5">
											{project && <ProjectIcon project={project} size={12} />}
											{project?.name ?? t("agentSessions.detail.noProject")}
										</span>
										{linkedEntries.length > 0 && (
											<span
												className="inline-flex items-center gap-1 tabular-nums"
												title={t("home.agents.linkedWorkTime")}
											>
												<ClockIcon aria-hidden className="size-3" />
												<span className="sr-only">
													{t("home.agents.linkedWorkTime")}
												</span>
												{formatDuration(workMinutes)}
											</span>
										)}
										{refs.map((ref) => (
											<GithubRefChip
												key={`${ref.fullName}#${ref.number}`}
												issue={ref}
											/>
										))}
										{refs.length === 0 && branch && (
											<span className="inline-flex min-w-0 items-center gap-1 font-mono text-[11px]">
												<GitBranchIcon
													aria-hidden
													className="size-3 shrink-0"
												/>
												<span className="truncate">{branch}</span>
											</span>
										)}
										{session.botName && <BotLabel name={session.botName} />}
										{totals && (
											<TokenSplit totals={totals} className="ml-auto" />
										)}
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
				fetchNextPage={() => sessions.fetchNextPage()}
			/>
		</section>
	);
}
