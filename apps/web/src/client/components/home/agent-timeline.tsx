import {
	type AgentSession,
	agentSessionTokenTotals,
	formatAgentTime,
	headlineTokens,
	type Project,
	todayInTimezone,
} from "@spantail/core";
import { useInfiniteQuery } from "@tanstack/react-query";
import { BotIcon, ClockIcon, GitBranchIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { AiAgentLabel } from "@/components/ai-agent-label";
import { DetailPanel } from "@/components/detail-panel";
import { useEntryDialog } from "@/components/entry-dialog";
import { distinctGithubRefs } from "@/components/github-refs";
import { TokenSplit } from "@/components/home/token-split";
import { InfiniteSentinel } from "@/components/infinite-sentinel";
import {
	COLUMN_HEADINGS_TOP,
	SlideFade,
	useSlidingColumns,
} from "@/components/project/member-days";
import { ProjectIcon } from "@/components/project-icon";
import { GitHubIcon } from "@/components/provider-icons";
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
 * A row shows the session's own agent time and its GitHub issues and pull
 * requests — or its branch when it has none.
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
	const { t } = useTranslation();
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
	const unknown = t("agentSessions.unknown");

	return (
		<section data-column={column} className="flex min-w-0 flex-col">
			{/* The agent and its total tokens over a thin rule the column's full
			    width, pinned below the title and tab rows while the column
			    scrolls, as the project page's member headings are. */}
			<header
				className="bg-background sticky z-10 pt-2"
				style={{ top: COLUMN_HEADINGS_TOP }}
			>
				<div className="flex h-10 items-center justify-between gap-3 border-b">
					<AiAgentLabel agent={row.agent} className="text-sm font-semibold" />
					<span className="shrink-0 text-sm font-semibold tabular-nums">
						{row.tokens
							? formatCompactNumber(headlineTokens(row.tokens))
							: unknown}
					</span>
				</div>
			</header>
			{sessions.isPending ? (
				<p className="text-muted-foreground p-4 text-center text-sm">
					{t("app.loading")}
				</p>
			) : (
				<ul className="flex flex-col">
					{list.map((session, index) => (
						<li key={session.id} data-nav-index={offset + index}>
							<SessionRow
								session={session}
								project={
									session.projectId
										? projectById.get(session.projectId)
										: undefined
								}
								timezone={timezone}
								active={activeId === session.id}
								onOpen={() => onOpen(session.id)}
							/>
						</li>
					))}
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

/**
 * One session row, always three lines: the title and its tokens; when, the
 * project, and ↓input ↑output, never wrapping; then, when it has any, its
 * issues and pull requests (or its branch), its agent time and its bot, in
 * that order, cut from the right when the column is narrow.
 */
function SessionRow({
	session,
	project,
	timezone,
	active,
	onOpen,
}: {
	session: AgentSession;
	project: Project | undefined;
	timezone: string;
	active: boolean;
	onOpen: () => void;
}) {
	const { t, i18n } = useTranslation();
	const today = useToday();
	const totals = agentSessionTokenTotals(session.usage);
	const refs = distinctGithubRefs(session.refs ?? []);
	const branch = refs.length === 0 ? session.branches?.[0] : undefined;
	const agentTime = session.agentTimeMs;
	const context =
		refs.length > 0 || branch || agentTime !== null || session.botName;
	return (
		<button
			type="button"
			onClick={onOpen}
			className={cn(
				"hover:bg-muted/50 -mx-2 flex w-[calc(100%+1rem)] flex-col gap-1 rounded-lg px-2 py-3 text-left transition-colors",
				active && "bg-muted",
			)}
		>
			<span className="flex items-start justify-between gap-3">
				<span
					title={session.title ?? undefined}
					className={cn(
						"min-w-0 truncate text-sm leading-snug font-medium",
						!session.title && "text-muted-foreground font-normal italic",
					)}
				>
					{session.title ?? t("agentSessions.untitled")}
				</span>
				<span className="shrink-0 text-sm font-semibold tabular-nums">
					{totals ? (
						formatCompactNumber(headlineTokens(totals))
					) : (
						<span className="text-muted-foreground font-normal">
							{t("agentSessions.unknown")}
						</span>
					)}
				</span>
			</span>
			<span className="text-muted-foreground flex items-center justify-between gap-3 text-xs">
				<span className="flex min-w-0 items-center gap-1.5">
					<span className="shrink-0 tabular-nums">
						{formatDay(
							todayInTimezone(timezone, new Date(session.startedAt)),
							i18n.language,
							{ now: today, weekday: "none" },
						)}{" "}
						{formatClock(session.startedAt, timezone)}
					</span>
					<span aria-hidden className="text-muted-foreground/50">
						·
					</span>
					<span className="flex min-w-0 items-center gap-1.5">
						{project && <ProjectIcon project={project} size={12} />}
						<span className="truncate">
							{project?.name ?? t("agentSessions.detail.noProject")}
						</span>
					</span>
				</span>
				{totals && (
					<TokenSplit totals={totals} className="shrink-0 text-[11px]" />
				)}
			</span>
			{context && (
				<span className="text-muted-foreground/90 flex min-w-0 items-center gap-3 overflow-hidden text-[11px] whitespace-nowrap">
					{refs.map((ref) => (
						<span
							key={`${ref.fullName}#${ref.number}`}
							title={`${ref.fullName}#${ref.number}`}
							className="inline-flex shrink-0 items-center gap-1 tabular-nums"
						>
							<GitHubIcon className="size-[11px]" decorative />
							<span className="sr-only">{ref.fullName}</span>#{ref.number}
						</span>
					))}
					{branch && (
						<span
							title={branch}
							className="inline-flex min-w-0 items-center gap-1 font-mono"
						>
							<GitBranchIcon aria-hidden className="size-[11px] shrink-0" />
							<span className="truncate">{branch}</span>
						</span>
					)}
					{agentTime !== null && (
						<span
							title={t("agentSessions.detail.agentTime")}
							className="inline-flex shrink-0 items-center gap-1 tabular-nums"
						>
							<ClockIcon aria-hidden className="size-[11px]" />
							<span className="sr-only">
								{t("agentSessions.detail.agentTime")}
							</span>
							{formatAgentTime(agentTime)}
						</span>
					)}
					{session.botName && (
						<span
							title={t("agentSessions.bot", { name: session.botName })}
							className="inline-flex min-w-0 items-center gap-1"
						>
							<BotIcon aria-hidden className="size-[11px] shrink-0" />
							<span className="sr-only">{t("agentSessions.detail.bot")}: </span>
							<span className="truncate">{session.botName}</span>
						</span>
					)}
				</span>
			)}
		</button>
	);
}
