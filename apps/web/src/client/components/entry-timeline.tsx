import type {
	AiAgentSummary,
	Project,
	WorkEntry,
	WorkEntryLinks,
} from "@spantail/core";
import { formatDuration, utcToZonedTime } from "@spantail/core";
import { SquarePenIcon } from "lucide-react";
import { useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { AiAgentLabel } from "@/components/ai-agent-label";
import { useEntryDialog } from "@/components/entry-dialog";
import {
	distinctGithubRefs,
	entryGithubRefs,
	GithubRefChip,
} from "@/components/github-refs";
import { ProjectIcon } from "@/components/project-icon";
import { Badge } from "@/components/ui/badge";
import { useEntryRowNav } from "@/hooks/use-entry-row-nav";
import { useToday } from "@/hooks/use-today";
import { useUserTimezone } from "@/hooks/use-user-timezone";
import { formatDay } from "@/lib/format";

export interface TimelineDay {
	date: string;
	totalMinutes: number;
	entries: WorkEntry[];
}

/** Groups entries by entry date, preserving the given (date-desc) order. */
export function groupEntriesByDate(entries: WorkEntry[]): TimelineDay[] {
	const days = new Map<string, TimelineDay>();
	for (const entry of entries) {
		let day = days.get(entry.entryDate);
		if (!day) {
			day = { date: entry.entryDate, totalMinutes: 0, entries: [] };
			days.set(entry.entryDate, day);
		}
		day.entries.push(entry);
		day.totalMinutes += entry.durationMinutes;
	}
	return [...days.values()];
}

interface EntryTimelineProps {
	entries: WorkEntry[];
	projects: Project[];
	/** Loads the next page when keyboard nav reaches the last entry. */
	onLoadMore?: () => void;
	/** Starts a daily report for the day (header pen button); hidden when absent. */
	onCreateReport?: (day: TimelineDay) => void;
	/**
	 * Each entry's links, by entry id: its rows then name the agents of the
	 * linked sessions and the GitHub issues and pull requests involved.
	 */
	links?: Map<string, WorkEntryLinks>;
}

/** The distinct agents of an entry's linked sessions, in session order. */
function linkedAgents(links: WorkEntryLinks | undefined): AiAgentSummary[] {
	const agents = new Map<string, AiAgentSummary>();
	for (const session of links?.agentSessions ?? [])
		if (session.agent && !agents.has(session.agent.id))
			agents.set(session.agent.id, session.agent);
	return [...agents.values()];
}

/** The entry's own GitHub issues first, then the linked sessions' refs. */
function linkedGithubRefs(entry: WorkEntry, links: WorkEntryLinks | undefined) {
	return distinctGithubRefs([
		...entryGithubRefs(entry),
		...(links?.agentSessions ?? []).flatMap((session) => session.refs ?? []),
	]);
}

/**
 * The personal work log as a vertical timeline: each day is a band with a
 * continuous rail and project-tinted entry nodes carrying the description,
 * project, tags, and duration — plus, given their links, the agents and the
 * GitHub issues and pull requests behind each entry.
 */
export function EntryTimeline({
	entries,
	projects,
	onLoadMore,
	onCreateReport,
	links,
}: EntryTimelineProps) {
	const { t, i18n } = useTranslation();
	const { openView } = useEntryDialog();
	const projectById = useMemo(
		() => new Map(projects.map((p) => [p.id, p])),
		[projects],
	);
	const today = useToday();
	const timezone = useUserTimezone();

	// Keyboard nav over the flat (cross-day) order; the highlight maps back to a
	// row via its entry id. Derive the grouping and the id→index map once per
	// entry list so rapid j/k key repeats only update highlight/scroll.
	const days = useMemo(() => groupEntriesByDate(entries), [entries]);
	const indexById = useMemo(
		() => new Map(entries.map((entry, i) => [entry.id, i])),
		[entries],
	);
	const containerRef = useRef<HTMLDivElement>(null);
	const { activeIndex } = useEntryRowNav(entries, containerRef, onLoadMore);

	return (
		<div ref={containerRef} className="flex flex-col gap-7">
			{days.map((day) => {
				const dayLabel = formatDay(day.date, i18n.language, {
					now: today,
					weekday: "long",
				});
				return (
					<section key={day.date} className="flex flex-col gap-4">
						<div className="flex items-center justify-between gap-3">
							<h3 className="font-heading text-sm font-semibold tracking-tight">
								{dayLabel}
							</h3>
							{onCreateReport ? (
								<button
									type="button"
									onClick={() => onCreateReport(day)}
									title={t("timeline.createReport", { date: dayLabel })}
									aria-label={t("timeline.createReport", { date: dayLabel })}
									className="border-border/70 text-muted-foreground hover:border-foreground/20 hover:bg-muted hover:text-foreground flex items-center gap-2 rounded-md border px-2 py-1 transition-colors"
								>
									<span className="text-xs tabular-nums">
										{formatDuration(day.totalMinutes)}
									</span>
									<span className="bg-border h-3 w-px" />
									<SquarePenIcon className="size-3.5" />
								</button>
							) : (
								<span className="text-muted-foreground text-sm tabular-nums">
									{formatDuration(day.totalMinutes)}
								</span>
							)}
						</div>
						<div className="relative">
							{/* continuous rail behind the nodes */}
							<span className="bg-border pointer-events-none absolute top-2 bottom-2 left-[5px] w-px" />
							<ul className="flex flex-col gap-4">
								{day.entries.map((entry) => {
									const idx = indexById.get(entry.id);
									const project = entry.projectId
										? projectById.get(entry.projectId)
										: undefined;
									const projectLabel = entry.projectId
										? (project?.name ?? entry.projectId)
										: t("projects.unassigned");
									const entryLinks = links?.get(entry.id);
									return (
										// The row body is a button (opens the detail panel, which
										// edits and deletes); the rail node is its sibling.
										<li
											key={entry.id}
											data-nav-index={idx}
											data-nav-active={
												activeIndex >= 0 && activeIndex === idx ? "" : undefined
											}
											className="group relative flex items-start gap-3"
										>
											<span className="relative z-10 mt-[3px] flex w-3 shrink-0 justify-center">
												{project ? (
													<span className="bg-background ring-background flex size-4 items-center justify-center rounded-full ring-4 transition-transform group-hover:scale-110">
														<ProjectIcon project={project} size={20} />
													</span>
												) : (
													<span className="bg-muted-foreground/40 ring-background size-4 rounded-full ring-4 transition-transform group-hover:scale-110" />
												)}
											</span>
											<button
												type="button"
												onClick={() => openView(entry)}
												className="group-data-[nav-active]:bg-muted group-data-[nav-active]:[&_[data-slot=badge]]:bg-background hover:bg-muted/50 -my-1 min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left transition-colors"
											>
												<span className="flex items-start justify-between gap-3">
													<span className="decoration-foreground/20 text-sm leading-snug underline-offset-4 group-hover:underline">
														{entry.description}
													</span>
													<span className="text-muted-foreground shrink-0 pt-px text-sm whitespace-nowrap tabular-nums">
														{formatDuration(entry.durationMinutes)}
													</span>
												</span>
												<span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
													<span className="text-muted-foreground text-xs font-medium">
														{projectLabel}
													</span>
													{(entry.startedAt || entry.endedAt) && (
														<span className="text-muted-foreground text-xs tabular-nums">
															{entry.startedAt &&
																utcToZonedTime(entry.startedAt, timezone)}
															–
															{entry.endedAt &&
																utcToZonedTime(entry.endedAt, timezone)}
														</span>
													)}
													{linkedAgents(entryLinks).map((agent) => (
														<AiAgentLabel
															key={agent.id}
															agent={agent}
															className="text-muted-foreground text-xs"
														/>
													))}
													{linkedGithubRefs(entry, entryLinks).map((ref) => (
														<GithubRefChip
															key={`${ref.fullName}#${ref.number}`}
															issue={ref}
														/>
													))}
													{entry.tags.map((tag) => (
														<Badge key={tag} variant="secondary">
															{tag}
														</Badge>
													))}
												</span>
											</button>
										</li>
									);
								})}
							</ul>
						</div>
					</section>
				);
			})}
		</div>
	);
}
