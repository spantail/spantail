import {
	type AgentSession,
	agentSessionTokenTotals,
	formatDuration,
	headlineTokens,
	type Project,
	todayInTimezone,
	type WorkEntry,
	type WorkEntryGithubRefTotal,
} from "@spantail/core";
import { CalendarIcon, ClockIcon, FolderIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { AgentTypeIcon } from "@/components/agent-icon";
import { aiAgentName } from "@/components/ai-agent-label";
import { entryGithubRefs, GithubRefList } from "@/components/github-refs";
import { TokenSplit } from "@/components/home/token-split";
import { MarkdownView } from "@/components/markdown-view";
import { ProjectIcon } from "@/components/project-icon";
import { Badge } from "@/components/ui/badge";
import { formatClock, formatCompactNumber, formatDay } from "@/lib/format";
import { cn } from "@/lib/utils";

interface EntryDetailProps {
	entry: WorkEntry;
	projectName: string;
	/** The entry's project, for its icon; null when unassigned. */
	project: Pick<Project, "name" | "hue" | "iconUrl"> | null;
	dateLabel: string;
	/** Local start–end time range, when both ends are recorded. */
	timeRange: string | null;
	/**
	 * The entry's issues and pull requests with the work logged on each; null
	 * while loading (the entry's own refs show without totals meanwhile).
	 */
	githubTotals: WorkEntryGithubRefTotal[] | null;
	/** Agent sessions this entry is linked to, filtered to what the viewer may read. */
	agentSessions: AgentSession[];
	/** Opens a linked session in the panel, in the entry's place. */
	onOpenSession: (session: AgentSession) => void;
	timezone: string;
}

/**
 * Read-only body of a work entry in the docked panel, in the design's order:
 * project / date / work time, tags, the note, the GitHub issues and pull
 * requests it carries, and the agent activity linked to it.
 */
export function EntryDetail({
	entry,
	projectName,
	project,
	dateLabel,
	timeRange,
	githubTotals,
	agentSessions,
	onOpenSession,
	timezone,
}: EntryDetailProps) {
	const { t } = useTranslation();

	return (
		<div className="flex flex-col gap-5">
			<div className="bg-muted/40 grid grid-cols-1 gap-4 rounded-xl border p-4 sm:grid-cols-3">
				<MetaItem
					icon={<FolderIcon className="size-3" />}
					label={t("entries.project")}
					value={
						project ? (
							<span className="flex items-center gap-1.5">
								<ProjectIcon project={project} />
								{projectName}
							</span>
						) : (
							projectName
						)
					}
				/>
				<MetaItem
					icon={<CalendarIcon className="size-3" />}
					label={t("entries.date")}
					value={dateLabel}
				/>
				<MetaItem
					icon={<ClockIcon className="size-3" />}
					label={t("entries.duration")}
					value={
						<span className="flex flex-col">
							<span className="tabular-nums">
								{formatDuration(entry.durationMinutes)}
							</span>
							{timeRange && (
								<span className="text-muted-foreground text-xs font-normal tabular-nums">
									{timeRange}
								</span>
							)}
						</span>
					}
				/>
			</div>

			{entry.tags.length > 0 && (
				<div className="flex flex-col gap-2">
					<MetaLabel>{t("entries.tags")}</MetaLabel>
					<div className="flex flex-wrap gap-1.5">
						{entry.tags.map((tag) => (
							<Badge key={tag} variant="secondary">
								{tag}
							</Badge>
						))}
					</div>
				</div>
			)}

			<div className="flex flex-col gap-2">
				<MetaLabel>{t("entries.note")}</MetaLabel>
				{entry.note?.trim() ? (
					<MarkdownView markdown={entry.note} />
				) : (
					<p className="text-muted-foreground text-sm italic">
						{t("entries.noNote")}
					</p>
				)}
			</div>

			{entry.githubRefs.length > 0 && (
				<div className="flex flex-col gap-2">
					<MetaLabel>{t("entries.links.githubSection")}</MetaLabel>
					<GithubRefList refs={entryGithubRefs(entry)} totals={githubTotals} />
				</div>
			)}

			{agentSessions.length > 0 && (
				<div className="flex flex-col gap-2">
					<MetaLabel>{t("entries.agentSessions.title")}</MetaLabel>
					{/* One row per linked session, each with its own agent's tokens:
					    tokens are never added up across agents. */}
					<ul className="-mx-2 flex flex-col">
						{agentSessions.map((session) => (
							<li key={session.id}>
								<SessionRow
									session={session}
									timezone={timezone}
									onOpen={() => onOpenSession(session)}
								/>
							</li>
						))}
					</ul>
				</div>
			)}
		</div>
	);
}

/** A linked session: its title and tokens, then its agent, start, and split. */
function SessionRow({
	session,
	timezone,
	onOpen,
}: {
	session: AgentSession;
	timezone: string;
	onOpen: () => void;
}) {
	const { t, i18n } = useTranslation();
	const today = todayInTimezone(timezone);
	const startedOn = todayInTimezone(timezone, new Date(session.startedAt));
	const totals = agentSessionTokenTotals(session.usage);
	return (
		<button
			type="button"
			onClick={onOpen}
			className="hover:bg-muted/60 flex w-full flex-col gap-1.5 rounded-lg px-2 py-2 text-left transition-colors"
		>
			<span className="flex w-full items-start justify-between gap-3">
				<span
					className={cn(
						"min-w-0 text-sm leading-snug break-words",
						!session.title?.trim() && "text-muted-foreground italic",
					)}
				>
					{session.title?.trim() || t("agentSessions.untitled")}
				</span>
				<span className="text-muted-foreground shrink-0 text-sm tabular-nums">
					{totals
						? formatCompactNumber(headlineTokens(totals))
						: t("agentSessions.unknown")}
				</span>
			</span>
			<span className="flex w-full items-center gap-2 text-xs">
				<span className="text-muted-foreground inline-flex min-w-0 items-center gap-1.5">
					<AgentTypeIcon type={session.product} className="size-3 shrink-0" />
					{session.agent ? (
						<span className="truncate">{aiAgentName(t, session.agent)}</span>
					) : (
						t(`agentSessions.agents.${session.product}`)
					)}
				</span>
				<span className="shrink-0 tabular-nums">
					{startedOn === today
						? formatClock(session.startedAt, timezone)
						: `${formatDay(startedOn, i18n.language, { now: today, weekday: "none" })} ${formatClock(session.startedAt, timezone)}`}
				</span>
				{totals && (
					<TokenSplit totals={totals} className="ml-auto text-[11px]" />
				)}
			</span>
		</button>
	);
}

function MetaLabel({ children }: { children: ReactNode }) {
	return (
		<p className="text-muted-foreground text-[11px] font-medium tracking-wider uppercase">
			{children}
		</p>
	);
}

function MetaItem({
	icon,
	label,
	value,
}: {
	icon: ReactNode;
	label: string;
	value: ReactNode;
}) {
	return (
		<div className="min-w-0">
			<p className="text-muted-foreground flex items-center gap-1 text-[11px] font-medium tracking-wider uppercase">
				{icon}
				{label}
			</p>
			<div className="mt-1 text-sm font-medium">{value}</div>
		</div>
	);
}
