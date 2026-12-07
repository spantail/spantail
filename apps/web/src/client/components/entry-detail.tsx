import {
	type AgentSession,
	agentSessionTokenTotals,
	formatDuration,
	headlineTokens,
	type Project,
	parseGithubRef,
	repoUrlFromFullName,
	todayInTimezone,
	type WorkEntry,
} from "@spantail/core";
import {
	CalendarIcon,
	ChevronRightIcon,
	ClockIcon,
	CodeIcon,
	FolderIcon,
	GitPullRequestIcon,
	GlobeIcon,
	PlugIcon,
	TerminalIcon,
} from "lucide-react";
import { type ComponentType, type ReactNode, useMemo } from "react";
import { useTranslation } from "react-i18next";

import { AiAgentLabel } from "@/components/ai-agent-label";
import { TokenSplit } from "@/components/home/token-split";
import { MarkdownView } from "@/components/markdown-view";
import { PersonAvatar } from "@/components/person-avatar";
import { ProjectIcon } from "@/components/project-icon";
import { GitHubIcon } from "@/components/provider-icons";
import { Badge } from "@/components/ui/badge";
import { useUserTimezone } from "@/hooks/use-user-timezone";
import { formatClock, formatCompactNumber, formatDay } from "@/lib/format";

/** Provenance chip icon per logging route. */
const SOURCE_ICONS: Record<
	WorkEntry["source"],
	ComponentType<{ className?: string }>
> = {
	web: GlobeIcon,
	cli: TerminalIcon,
	mcp: PlugIcon,
	api: CodeIcon,
	github: GitHubIcon,
};

interface EntryDetailProps {
	entry: WorkEntry;
	projectName: string;
	/** The entry's project, for its icon; null when unassigned. */
	project: Pick<Project, "name" | "hue" | "iconUrl"> | null;
	dateLabel: string;
	/** Local start–end time range, when both ends are recorded. */
	timeRange: string | null;
	/** Author's display name; null when the viewer owns the entry. */
	authorName: string | null;
	/** Agent sessions this entry is linked to, filtered to what the viewer may read. */
	agentSessions: AgentSession[];
}

/**
 * Read-only body of a work entry, shown in the entry dialog: a metadata panel
 * (project / date / duration), tags, the note, an agent-activity card for
 * entries logged from agent sessions, and an author byline for entries the
 * viewer doesn't own.
 */
export function EntryDetail({
	entry,
	projectName,
	project,
	dateLabel,
	timeRange,
	authorName,
	agentSessions,
}: EntryDetailProps) {
	const { t, i18n } = useTranslation();
	const timezone = useUserTimezone();
	const today = todayInTimezone(timezone);
	const SourceIcon = SOURCE_ICONS[entry.source];
	const sourceLabel = t(`entries.sources.${entry.source}`);

	// Distinct GitHub refs the linked sessions carry, deduped case-insensitively.
	// Only strictly-formatted refs become links — an unparsed ref is never an href.
	const refs = useMemo(() => {
		const seen = new Set<string>();
		const out: { fullName: string; number: number }[] = [];
		for (const session of agentSessions) {
			for (const ref of session.refs ?? []) {
				const parsed = parseGithubRef(ref);
				if (!parsed) continue;
				const key = `${parsed.fullName.toLowerCase()}#${parsed.number}`;
				if (seen.has(key)) continue;
				seen.add(key);
				out.push(parsed);
			}
		}
		return out;
	}, [agentSessions]);

	return (
		<div className="flex flex-col gap-5">
			<div className="bg-muted/40 grid grid-cols-1 gap-4 rounded-xl border p-4 sm:grid-cols-3">
				<MetaItem
					icon={<FolderIcon className="size-3.5" />}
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
					icon={<CalendarIcon className="size-3.5" />}
					label={t("entries.date")}
					value={dateLabel}
				/>
				<MetaItem
					icon={<ClockIcon className="size-3.5" />}
					label={t("entries.durationColumn")}
					value={
						<span className="flex flex-wrap items-baseline gap-x-1.5">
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

			{agentSessions.length > 0 && (
				<div className="flex flex-col gap-2">
					<MetaLabel>{t("entries.agentSessions.title")}</MetaLabel>
					{/* One row per linked session, each with its own agent's tokens:
					    tokens are never added up across agents. */}
					<ul className="divide-border/70 flex flex-col divide-y">
						{agentSessions.map((session) => {
							const totals = agentSessionTokenTotals(session.usage);
							return (
								<li key={session.id} className="flex flex-col gap-1 py-2">
									<span className="flex items-start justify-between gap-3">
										<span className="min-w-0 text-[13px] break-words">
											{session.title?.trim() ||
												t("entries.agentSessions.untitled")}
										</span>
										<span className="shrink-0 text-[13px] tabular-nums">
											{totals
												? formatCompactNumber(headlineTokens(totals))
												: t("agentSessions.unknown")}
										</span>
									</span>
									<span className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
										{session.agent ? (
											<AiAgentLabel agent={session.agent} />
										) : (
											t(`agentSessions.agents.${session.product}`)
										)}
										<span className="tabular-nums">
											{formatDay(
												todayInTimezone(timezone, new Date(session.startedAt)),
												i18n.language,
												{ now: today, weekday: "none" },
											)}{" "}
											{formatClock(session.startedAt, timezone)}
										</span>
										{totals && (
											<TokenSplit totals={totals} className="ml-auto" />
										)}
									</span>
								</li>
							);
						})}
					</ul>
				</div>
			)}

			{refs.length > 0 && (
				<div className="flex flex-col gap-2">
					<MetaLabel>{t("entries.agentSessions.refs")}</MetaLabel>
					<div className="flex flex-col gap-1.5">
						{refs.map((ref) => (
							<a
								key={`${ref.fullName}#${ref.number}`}
								href={`${repoUrlFromFullName(ref.fullName)}/pull/${ref.number}`}
								target="_blank"
								rel="noopener noreferrer"
								className="group bg-background hover:border-foreground/25 hover:bg-muted/50 flex items-center gap-2.5 rounded-lg border px-3 py-2 text-sm transition-colors"
							>
								<GitPullRequestIcon className="text-muted-foreground size-3.5 shrink-0" />
								<span className="min-w-0 flex-1 truncate font-mono text-[13px]">
									<span className="text-muted-foreground">{ref.fullName}</span>
									<span className="text-foreground">#{ref.number}</span>
								</span>
								<ChevronRightIcon className="text-muted-foreground/50 group-hover:text-muted-foreground size-3.5 shrink-0 transition-transform group-hover:translate-x-0.5" />
							</a>
						))}
					</div>
				</div>
			)}

			<div className="flex items-center justify-between gap-3 border-t pt-3">
				{authorName ? (
					<div className="flex min-w-0 items-center gap-2">
						<PersonAvatar name={authorName} size={24} />
						<span className="text-muted-foreground truncate text-sm">
							{authorName}
						</span>
					</div>
				) : (
					<span />
				)}
				<span
					title={`${t("entries.source")} ${sourceLabel}`}
					className="inline-flex shrink-0 items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-xs font-medium"
				>
					<SourceIcon className="text-muted-foreground size-3" />
					{sourceLabel}
				</span>
			</div>
		</div>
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
		<div className="flex items-start gap-2.5">
			<div className="bg-background text-muted-foreground mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md">
				{icon}
			</div>
			<div className="min-w-0">
				<MetaLabel>{label}</MetaLabel>
				<div className="mt-0.5 text-sm font-medium">{value}</div>
			</div>
		</div>
	);
}
