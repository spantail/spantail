import {
	type AgentSession,
	agentSessionTokenTotals,
	formatDuration,
	type Project,
	repoUrlFromFullName,
	todayInTimezone,
	type WorkEntry,
	type WorkEntryGithubRefTotal,
} from "@spantail/core";
import {
	CalendarIcon,
	ClockIcon,
	ExternalLinkIcon,
	FolderIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { AiAgentLabel } from "@/components/ai-agent-label";
import { TokenSplit } from "@/components/home/token-split";
import { MarkdownView } from "@/components/markdown-view";
import { ProjectIcon } from "@/components/project-icon";
import { GitHubIcon } from "@/components/provider-icons";
import { Badge } from "@/components/ui/badge";
import { formatClock, formatCompactNumber, formatDay } from "@/lib/format";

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
	timezone,
}: EntryDetailProps) {
	const { t, i18n } = useTranslation();
	const today = todayInTimezone(timezone);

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
					<ul className="flex flex-col gap-3">
						{entry.githubRefs.map((ref) => {
							const total = githubTotals?.find(
								(item) => item.repo === ref.repo && item.number === ref.number,
							);
							return (
								<li
									key={`${ref.repo}#${ref.number}`}
									className="flex items-start gap-2.5"
								>
									<GitHubIcon className="text-muted-foreground mt-0.5 size-4 shrink-0" />
									<div className="flex min-w-0 flex-col gap-0.5">
										{/* The title and state come from GitHub (#316); until
										    then the item is named by its number and repo.
										    GitHub redirects /issues/N to /pull/N for a PR. */}
										<a
											href={`${repoUrlFromFullName(ref.repo)}/issues/${ref.number}`}
											target="_blank"
											rel="noopener noreferrer"
											className="inline-flex items-center gap-1 text-sm font-medium hover:underline"
										>
											#{ref.number}
											<ExternalLinkIcon className="text-muted-foreground size-3" />
										</a>
										<span className="text-muted-foreground truncate text-xs">
											{ref.repo}
										</span>
										{total && (
											<span className="text-muted-foreground flex items-center gap-1 text-xs tabular-nums">
												<ClockIcon className="size-3" />
												{t("entries.links.githubTotal", {
													duration: formatDuration(total.totalMinutes),
													count: total.entryCount,
												})}
											</span>
										)}
									</div>
								</li>
							);
						})}
					</ul>
				</div>
			)}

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
												? formatCompactNumber(totals.totalTokens)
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
		<div className="min-w-0">
			<p className="text-muted-foreground flex items-center gap-1 text-[11px] font-medium tracking-wider uppercase">
				{icon}
				{label}
			</p>
			<div className="mt-1 text-sm font-medium">{value}</div>
		</div>
	);
}
