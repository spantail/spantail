import {
	type AgentSession,
	type AgentSessionTokenTotals,
	type AiAgentSummary,
	agentSessionTokenTotals,
	formatDuration,
	type GithubItemFacts,
	headlineTokens,
	repoUrlFromFullName,
	todayInTimezone,
	type WorkEntry,
} from "@spantail/core";
import { useQuery } from "@tanstack/react-query";
import { ClockIcon, ExternalLinkIcon, ZapIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";

import { AgentTypeIcon } from "@/components/agent-icon";
import { AiAgentLabel, aiAgentName } from "@/components/ai-agent-label";
import { entryGithubRefs, GithubRefChip } from "@/components/github-refs";
import { TokenSplit } from "@/components/home/token-split";
import { PersonAvatar } from "@/components/person-avatar";
import { GitHubIcon } from "@/components/provider-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { UnknownMark } from "@/components/unknown-mark";
import { useToday } from "@/hooks/use-today";
import { useUserTimezone } from "@/hooks/use-user-timezone";
import { api } from "@/lib/api";
import { formatCompactNumber, formatDay } from "@/lib/format";
import { cn } from "@/lib/utils";

type Person = (userId: string) => { name: string; imageUrl: string | null };

/** An issue's or pull request's page on GitHub (GitHub redirects `/issues/N`). */
export const githubItemUrl = (repo: string, number: number) =>
	`${repoUrlFromFullName(repo)}/issues/${number}`;

/** "PR #12" or "Issue #12" when GitHub said which; "#12" until then. */
export function githubItemLabel(
	t: (key: string) => string,
	item: GithubItemFacts | null,
	number: number,
): string {
	if (!item) return `#${number}`;
	return `${t(item.kind === "pull_request" ? "projectPage.github.pr" : "projectPage.github.issue")} #${number}`;
}

const STATE_COLOR: Record<GithubItemFacts["state"], string> = {
	open: "oklch(0.6 0.15 150)",
	merged: "oklch(0.6 0.17 300)",
	closed: "oklch(0.58 0.02 260)",
};

/** An issue's or pull request's state, as a coloured pill. */
export function GithubStateBadge({
	state,
}: {
	state: GithubItemFacts["state"];
}) {
	const { t } = useTranslation();
	const color = STATE_COLOR[state];
	return (
		<span
			className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap"
			style={{
				color,
				background: `color-mix(in oklch, ${color} 14%, transparent)`,
			}}
		>
			<span className="size-1.5 rounded-full" style={{ background: color }} />
			{t(`projectPage.github.state.${state}`)}
		</span>
	);
}

/**
 * Issue or pull request at a glance, as on GitHub: a ring with a dot (issue)
 * or the branch-and-arrow mark (pull request), in its state's colour. Until
 * GitHub has said (no App), neither kind nor state is known: the GitHub
 * mark, muted.
 */
export function GithubKindIcon({
	item,
	className,
}: {
	item: GithubItemFacts | null;
	className?: string;
}) {
	const { t } = useTranslation();
	if (!item)
		return (
			<GitHubIcon
				className={cn("text-muted-foreground size-4 shrink-0", className)}
			/>
		);
	const pr = item.kind === "pull_request";
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2"
			strokeLinecap="round"
			strokeLinejoin="round"
			className={cn("size-4 shrink-0", className)}
			style={{ color: STATE_COLOR[item.state] }}
			role="img"
			aria-label={t(pr ? "projectPage.github.pr" : "projectPage.github.issue")}
		>
			{pr ? (
				<>
					<circle cx="6" cy="6" r="2.5" />
					<circle cx="6" cy="18" r="2.5" />
					<circle cx="18" cy="18" r="2.5" />
					<path d="M6 8.5v7" />
					<path d="M18 15.5V9a3 3 0 0 0-3-3h-3.5" />
					<path d="M14 3.5 11.5 6 14 8.5" />
				</>
			) : (
				<>
					<circle cx="12" cy="12" r="9" />
					<circle cx="12" cy="12" r="1.6" fill="currentColor" />
				</>
			)}
		</svg>
	);
}

/**
 * The tokens of some sessions as one figure: every member's agents together
 * (input + output, the split under it), like the GitHub tab's column.
 * Unknown usage is marked, never added as 0.
 */
function SessionsTokens({ sessions }: { sessions: AgentSession[] }) {
	const { t } = useTranslation();
	if (sessions.length === 0) return <>—</>;
	let known: AgentSessionTokenTotals | null = null;
	let unknown = 0;
	for (const session of sessions) {
		const totals = agentSessionTokenTotals(session.usage);
		if (!totals) {
			unknown += 1;
			continue;
		}
		known ??= {
			inputTokens: 0,
			outputTokens: 0,
			cacheReadTokens: 0,
			cacheCreationTokens: 0,
			totalTokens: 0,
		};
		known.inputTokens += totals.inputTokens;
		known.outputTokens += totals.outputTokens;
		known.cacheReadTokens += totals.cacheReadTokens;
		known.cacheCreationTokens += totals.cacheCreationTokens;
		known.totalTokens += totals.totalTokens;
	}
	if (!known)
		return (
			<span className="text-muted-foreground">
				{t("agentSessions.unknown")}
			</span>
		);
	return (
		<>
			<span className="flex items-center gap-1 tabular-nums">
				{formatCompactNumber(headlineTokens(known))}
				{unknown > 0 && <UnknownMark count={unknown} />}
			</span>
			<span className="block">
				<TokenSplit totals={known} className="text-[11px] font-normal" />
			</span>
		</>
	);
}

/** One agent's tokens on something: known sum, or "Unknown". */
export interface AgentTokens {
	agent: AiAgentSummary;
	tokens: AgentSessionTokenTotals | null;
	partlyUnknown: boolean;
}

/** A member's tokens per agent, one line each: icon, name, amount, split. */
function AgentTokenLines({ agents }: { agents: AgentTokens[] }) {
	const { t } = useTranslation();
	return (
		<span className="flex flex-col gap-0.5">
			{agents.map((row) => (
				<span
					key={row.agent.id}
					className="flex items-baseline justify-between gap-2 tabular-nums"
				>
					<span className="text-muted-foreground inline-flex min-w-0 items-center gap-1.5 text-xs">
						<AgentTypeIcon type={row.agent.product} className="size-3" />
						<span className="truncate">{aiAgentName(t, row.agent)}</span>
					</span>
					<span className="flex items-baseline gap-2">
						{row.tokens ? (
							<>
								<span>{formatCompactNumber(headlineTokens(row.tokens))}</span>
								{row.partlyUnknown && (
									<span className="text-muted-foreground text-xs">
										{t("projectPage.github.partlyUnknown")}
									</span>
								)}
								<TokenSplit totals={row.tokens} className="text-[11px]" />
							</>
						) : (
							<span className="text-muted-foreground">
								{t("agentSessions.unknown")}
							</span>
						)}
					</span>
				</span>
			))}
		</span>
	);
}

/** Sessions' tokens per agent (one member's, or all of an item's). */
function tokensByAgent(sessions: AgentSession[]): AgentTokens[] {
	const byAgent = new Map<string, AgentTokens>();
	for (const session of sessions) {
		if (!session.agent) continue;
		const row = byAgent.get(session.agent.id) ?? {
			agent: session.agent,
			tokens: null,
			partlyUnknown: false,
		};
		byAgent.set(session.agent.id, row);
		const totals = agentSessionTokenTotals(session.usage);
		if (!totals) {
			row.partlyUnknown = true;
			continue;
		}
		const sum = row.tokens ?? {
			inputTokens: 0,
			outputTokens: 0,
			cacheReadTokens: 0,
			cacheCreationTokens: 0,
			totalTokens: 0,
		};
		sum.inputTokens += totals.inputTokens;
		sum.outputTokens += totals.outputTokens;
		sum.cacheReadTokens += totals.cacheReadTokens;
		sum.cacheCreationTokens += totals.cacheCreationTokens;
		sum.totalTokens += totals.totalTokens;
		row.tokens = sum;
	}
	return [...byAgent.values()].map((row) => ({
		...row,
		partlyUnknown: row.tokens !== null && row.partlyUnknown,
	}));
}

// Rows a list shows before "Show all".
const FEW = 5;

/**
 * An issue or pull request of a project, in the docked panel: everything on
 * it in the project, any date and any member — its work time and each
 * agent's tokens, each member's share, and its work entries and sessions,
 * which open in the same panel.
 */
export function GithubItemBody({
	projectId,
	repo,
	number,
	item,
	personOf,
	onOpenEntry,
	onOpenSession,
}: {
	projectId: string;
	repo: string;
	number: number;
	item: GithubItemFacts | null;
	personOf: Person;
	onOpenEntry: (entry: WorkEntry) => void;
	onOpenSession: (session: AgentSession) => void;
}) {
	const { t } = useTranslation();
	const timezone = useUserTimezone();
	const [tab, setTab] = useState<"entries" | "sessions">("entries");
	const detail = useQuery({
		queryKey: ["project-github-item", projectId, repo, number],
		queryFn: () => api.getProjectGithubItem(projectId, { repo, number }),
	});
	const entries = detail.data?.workEntries ?? [];
	const sessions = detail.data?.agentSessions ?? [];
	const minutes = entries.reduce((sum, e) => sum + e.durationMinutes, 0);
	// Per member: work time, then each agent's tokens — most work time first.
	const people = [
		...new Set([
			...entries.map((e) => e.userId),
			...sessions.flatMap((s) => (s.userId ? [s.userId] : [])),
		]),
	]
		.map((id) => {
			const mine = entries.filter((e) => e.userId === id);
			return {
				id,
				minutes: mine.reduce((sum, e) => sum + e.durationMinutes, 0),
				hasEntries: mine.length > 0,
				agents: tokensByAgent(sessions.filter((s) => s.userId === id)),
			};
		})
		.sort((a, b) => b.minutes - a.minutes);
	const sessionDay = (s: AgentSession) =>
		todayInTimezone(timezone, new Date(s.startedAt));

	const header = (
		<div className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
			{(detail.data?.item ?? item) && (
				<GithubStateBadge
					state={(detail.data?.item ?? item)?.state ?? "open"}
				/>
			)}
			<span className="tabular-nums">
				{githubItemLabel(t, detail.data?.item ?? item, number)} · {repo}
			</span>
		</div>
	);
	// A failed lookup says so, with a retry: never an empty issue.
	if (detail.isError) {
		return (
			<div className="flex flex-col gap-6">
				{header}
				<div className="flex flex-col items-center gap-2 py-6 text-center">
					<p className="text-muted-foreground text-sm">{t("errors.generic")}</p>
					<Button variant="outline" size="sm" onClick={() => detail.refetch()}>
						{t("projectPage.retry")}
					</Button>
				</div>
			</div>
		);
	}

	return (
		<div className="flex flex-col gap-6">
			{header}
			<div className="bg-muted/50 grid grid-cols-2 gap-x-5 rounded-xl px-4 py-3.5">
				<Meta
					icon={<ClockIcon className="size-3" />}
					label={t("home.summary.workTime")}
				>
					<span className="tabular-nums">
						{entries.length ? formatDuration(minutes) : "—"}
					</span>
				</Meta>
				<Meta
					icon={<ZapIcon className="size-3" />}
					label={t("home.summary.tokens")}
				>
					<SessionsTokens sessions={sessions} />
				</Meta>
			</div>
			{people.length > 0 && (
				<section className="flex flex-col gap-2">
					<Label>{t("projectPage.github.members")}</Label>
					<ul className="divide-border/70 flex flex-col divide-y">
						{people.map((m) => {
							const p = personOf(m.id);
							return (
								<li key={m.id} className="flex flex-col gap-1 py-2 first:pt-0">
									<span className="flex items-center justify-between gap-3">
										<span className="inline-flex min-w-0 items-center gap-2 text-sm font-medium">
											<PersonAvatar
												name={p.name}
												imageUrl={p.imageUrl}
												size={18}
											/>
											<span className="truncate">{p.name}</span>
										</span>
										<span
											className={cn(
												"shrink-0 text-sm tabular-nums",
												m.hasEntries
													? "font-semibold"
													: "text-muted-foreground",
											)}
										>
											{m.hasEntries ? formatDuration(m.minutes) : "—"}
										</span>
									</span>
									{m.agents.length > 0 && (
										<span className="pl-[26px] text-xs">
											<AgentTokenLines agents={m.agents} />
										</span>
									)}
								</li>
							);
						})}
					</ul>
				</section>
			)}
			<div className="flex flex-col gap-2">
				<div role="tablist" className="flex gap-1 border-b">
					{(["entries", "sessions"] as const).map((key) => (
						<button
							key={key}
							type="button"
							role="tab"
							aria-selected={tab === key}
							onClick={() => setTab(key)}
							className={cn(
								"-mb-px border-b-2 px-2.5 py-1.5 text-sm font-medium transition-colors",
								tab === key
									? "border-foreground text-foreground"
									: "text-muted-foreground hover:text-foreground border-transparent",
							)}
						>
							{t(
								key === "entries"
									? "projectPage.tabs.work"
									: "projectPage.github.sessions",
							)}
						</button>
					))}
				</div>
				<div role="tabpanel">
					{detail.isPending ? (
						<p className="text-muted-foreground pt-2 text-sm">
							{t("app.loading")}
						</p>
					) : tab === "entries" ? (
						entries.length ? (
							<DayList
								key="entries"
								items={entries}
								dateOf={(e) => e.entryDate}
								keyOf={(e) => e.id}
								render={(e) => (
									<EntryRow
										entry={e}
										self={{ repo, number }}
										person={personOf(e.userId)}
										onOpen={() => onOpenEntry(e)}
									/>
								)}
							/>
						) : (
							<p className="text-muted-foreground pt-2 text-sm">
								{t("projectPage.github.noEntries")}
							</p>
						)
					) : sessions.length ? (
						<DayList
							key="sessions"
							items={sessions}
							dateOf={sessionDay}
							keyOf={(s) => s.id}
							render={(s) => (
								<SessionRow
									session={s}
									person={s.userId ? personOf(s.userId) : null}
									onOpen={() => onOpenSession(s)}
								/>
							)}
						/>
					) : (
						<p className="text-muted-foreground pt-2 text-sm">
							{t("projectPage.github.noSessions")}
						</p>
					)}
				</div>
			</div>
		</div>
	);
}

function Label({ children }: { children: ReactNode }) {
	return (
		<p className="text-muted-foreground text-[11px] font-medium tracking-wider uppercase">
			{children}
		</p>
	);
}

function Meta({
	icon,
	label,
	children,
}: {
	icon: ReactNode;
	label: string;
	children: ReactNode;
}) {
	return (
		<div className="min-w-0">
			<p className="text-muted-foreground flex items-center gap-1 text-[11px] font-medium tracking-wider whitespace-nowrap uppercase">
				{icon}
				{label}
			</p>
			<div className="mt-1 text-sm font-medium">{children}</div>
		</div>
	);
}

/** Rows grouped by day, newest first: the latest few, then "Show all". */
function DayList<T>({
	items,
	dateOf,
	keyOf,
	render,
}: {
	items: T[];
	dateOf: (item: T) => string;
	keyOf: (item: T) => string;
	render: (item: T) => ReactNode;
}) {
	const { t, i18n } = useTranslation();
	const today = useToday();
	const [all, setAll] = useState(false);
	const sorted = [...items].sort((a, b) => dateOf(b).localeCompare(dateOf(a)));
	const shown = all ? sorted : sorted.slice(0, FEW);
	const days = [...new Set(shown.map(dateOf))];
	return (
		<div className="flex flex-col gap-1">
			{days.map((day) => (
				<div key={day} className="flex flex-col">
					<p className="pt-1.5 pb-0.5 text-xs font-medium tabular-nums">
						{formatDay(day, i18n.language, { now: today })}
					</p>
					<ul className="-mx-2 flex flex-col">
						{shown
							.filter((item) => dateOf(item) === day)
							.map((item) => (
								<li key={keyOf(item)}>{render(item)}</li>
							))}
					</ul>
				</div>
			))}
			{sorted.length > FEW && (
				<button
					type="button"
					onClick={() => setAll(!all)}
					className="decoration-foreground/20 hover:decoration-foreground mt-1 self-start text-sm font-medium underline underline-offset-4"
				>
					{all
						? t("projectPage.github.showFewer")
						: t("projectPage.github.showAll", { count: sorted.length - FEW })}
				</button>
			)}
		</div>
	);
}

/** A work entry on the item: what and how long; who, other refs, and tags. */
function EntryRow({
	entry,
	self,
	person,
	onOpen,
}: {
	entry: WorkEntry;
	self: { repo: string; number: number };
	person: { name: string; imageUrl: string | null };
	onOpen: () => void;
}) {
	const others = entryGithubRefs(entry).filter(
		(ref) =>
			!(ref.fullName.toLowerCase() === self.repo && ref.number === self.number),
	);
	const chips = [
		...others.map((ref) => (
			<GithubRefChip key={`${ref.fullName}#${ref.number}`} issue={ref} />
		)),
		...entry.tags.map((tag) => (
			<Badge key={`t:${tag}`} variant="secondary">
				{tag}
			</Badge>
		)),
	];
	return (
		<button
			type="button"
			onClick={onOpen}
			className="hover:bg-muted/60 w-full rounded-lg px-2 py-2 text-left transition-colors"
		>
			<span className="flex items-baseline justify-between gap-3">
				<span
					className="min-w-0 truncate text-sm leading-snug"
					title={entry.description}
				>
					{entry.description}
				</span>
				<span className="text-muted-foreground shrink-0 text-sm tabular-nums">
					{formatDuration(entry.durationMinutes)}
				</span>
			</span>
			<span className="mt-1.5 flex items-center gap-2 whitespace-nowrap">
				<span className="text-muted-foreground inline-flex shrink-0 items-center gap-1.5 text-xs">
					<PersonAvatar
						name={person.name}
						imageUrl={person.imageUrl}
						size={14}
					/>
					{person.name}
				</span>
				{chips.slice(0, 2)}
				{chips.length > 2 && (
					<span className="text-muted-foreground shrink-0 text-[11px]">
						+{chips.length - 2}
					</span>
				)}
			</span>
		</button>
	);
}

/** A session on the item: title and tokens; who, its agent, and the split. */
function SessionRow({
	session,
	person,
	onOpen,
}: {
	session: AgentSession;
	person: { name: string; imageUrl: string | null } | null;
	onOpen: () => void;
}) {
	const { t } = useTranslation();
	const totals = agentSessionTokenTotals(session.usage);
	return (
		<button
			type="button"
			onClick={onOpen}
			className="hover:bg-muted/60 w-full rounded-lg px-2 py-2 text-left transition-colors"
		>
			<span className="flex items-baseline justify-between gap-3">
				<span
					className={cn(
						"min-w-0 truncate text-sm leading-snug",
						!session.title && "text-muted-foreground italic",
					)}
				>
					{session.title ?? t("agentSessions.untitled")}
				</span>
				<span className="text-muted-foreground shrink-0 text-sm tabular-nums">
					{totals
						? formatCompactNumber(headlineTokens(totals))
						: t("agentSessions.unknown")}
				</span>
			</span>
			<span className="text-muted-foreground mt-1.5 flex items-center gap-3 text-xs whitespace-nowrap">
				{person && (
					<span className="inline-flex shrink-0 items-center gap-1.5">
						<PersonAvatar
							name={person.name}
							imageUrl={person.imageUrl}
							size={14}
						/>
						{person.name}
					</span>
				)}
				<span className="inline-flex shrink-0 items-center gap-1">
					<AgentTypeIcon type={session.product} className="size-3" />
					{session.agent ? (
						<AiAgentLabel agent={session.agent} />
					) : (
						t(`agentSessions.agents.${session.product}`)
					)}
				</span>
				{totals && (
					<TokenSplit totals={totals} className="ml-auto text-[11px]" />
				)}
			</span>
		</button>
	);
}

/** The external-link mark after a title that opens GitHub. */
export function ExternalMark() {
	return (
		<ExternalLinkIcon className="text-muted-foreground ml-1 inline-block size-3 -translate-y-px" />
	);
}
