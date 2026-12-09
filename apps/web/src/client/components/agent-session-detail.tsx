import {
	type AgentSession,
	agentSessionTokenTotals,
	formatAgentTime,
	formatDuration,
	headlineTokens,
	type Project,
	parseGithubRef,
	repoFullNameFromUrl,
	todayInTimezone,
	type WorkEntry,
	type WorkEntryGithubRefTotal,
} from "@spantail/core";
import { useQueries, useQuery } from "@tanstack/react-query";
import { BotIcon, FolderIcon, ZapIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import {
	distinctGithubRefs,
	entryGithubRefs,
	GithubRefList,
} from "@/components/github-refs";
import { TokenSplit } from "@/components/home/token-split";
import { ProjectIcon } from "@/components/project-icon";
import { Badge } from "@/components/ui/badge";
import { useProjectsById } from "@/hooks/use-projects";
import { api } from "@/lib/api";
import { formatClock, formatCompactNumber, formatDay } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/lib/workspace";

/**
 * Read-only body of one V2 agent session (its title is the panel heading and
 * its agent the line above it): its project and tokens, the details of the run
 * (bot, repository, branch, agent time, when), tokens per model and kind, the
 * work entries it is linked to, and its GitHub issues and pull requests. A
 * quantity the agent has not reported reads "Unknown", never 0.
 */
export function AgentSessionDetail({
	session,
	project,
	timezone,
	onOpenEntry,
}: {
	session: AgentSession;
	/** The session's project, when it has one the viewer can see. */
	project?: Project;
	timezone: string;
	/** Opens a linked work entry in the panel, in the session's place. */
	onOpenEntry: (entry: WorkEntry) => void;
}) {
	const { t, i18n } = useTranslation();
	const unknown = t("agentSessions.unknown");
	const today = todayInTimezone(timezone);
	const totals = agentSessionTokenTotals(session.usage);
	const { current } = useWorkspace();
	// The linked entries the viewer may read, with their GitHub refs. Keyed
	// under the workspace's work entries so logging or editing one refreshes it.
	const linked = useQuery({
		queryKey: ["work-entries", current?.id, "agent-session", session.id],
		queryFn: () => api.listAgentSessionWorkEntries(session.id),
	});
	const linkedEntries = linked.data ?? [];
	// By the entries' own workspaces: a session in Other can be linked from any.
	const projectById = useProjectsById(
		linkedEntries.map((entry) => entry.workspaceId),
	);
	// The session's own refs, then the issues its linked entries were logged against.
	const refs = distinctGithubRefs([
		...(session.refs ?? []),
		...linkedEntries.flatMap((entry) => entryGithubRefs(entry)),
	]);
	// The work logged on each: what the linked entries' panels read, so a ref
	// only the session carries has no total.
	const githubTotals = useQueries({
		queries: linkedEntries
			.filter((entry) => entry.githubRefs.length > 0)
			.map((entry) => ({
				queryKey: ["work-entry-github-refs", entry.workspaceId, entry.id],
				queryFn: () => api.listWorkEntryGithubRefTotals(entry.id),
			})),
		combine: (results): WorkEntryGithubRefTotal[] =>
			results.flatMap((r) => r.data ?? []),
	});
	// GitHub's facts on the session's own refs (a linked entry's come with
	// its totals).
	const githubItems = useQuery({
		queryKey: ["agent-session-github-items", session.id],
		queryFn: () => api.listAgentSessionGithubItems(session.id),
		enabled: (session.refs ?? []).some((ref) => parseGithubRef(ref)),
	});
	// Refs that are not GitHub issues stay visible, unlinked.
	const otherRefs = (session.refs ?? []).filter((ref) => !parseGithubRef(ref));
	const startedOn = todayInTimezone(timezone, new Date(session.startedAt));
	const endedOn = session.endedAt
		? todayInTimezone(timezone, new Date(session.endedAt))
		: startedOn;
	const day = (date: string) => formatDay(date, i18n.language, { now: today });
	const repository = session.repositoryUrl
		? (repoFullNameFromUrl(session.repositoryUrl) ??
			session.repositoryUrl.replace(/^https?:\/\//, ""))
		: null;
	const usage = session.usage ?? [];

	return (
		<div className="flex flex-col gap-7">
			<div className="bg-muted/50 grid grid-cols-2 gap-x-5 rounded-xl px-4 py-3.5">
				<MetaItem
					icon={<FolderIcon className="size-3 shrink-0" />}
					label={t("agentSessions.detail.project")}
					value={
						project ? (
							<span
								className="flex min-w-0 items-center gap-1.5"
								title={project.name}
							>
								<ProjectIcon project={project} />
								<span className="min-w-0 truncate">{project.name}</span>
							</span>
						) : (
							<span className="text-muted-foreground">
								{session.workspaceId === null
									? t("agentActivity.other")
									: t("agentSessions.detail.none")}
							</span>
						)
					}
				/>
				<MetaItem
					icon={<ZapIcon className="size-3 shrink-0" />}
					label={t("agentSessions.detail.tokens")}
					value={
						totals ? (
							<>
								<span className="block tabular-nums">
									{formatCompactNumber(headlineTokens(totals))}
								</span>
								<TokenSplit
									totals={totals}
									className="text-[11px] font-normal"
								/>
							</>
						) : (
							<span className="text-muted-foreground">{unknown}</span>
						)
					}
				/>
			</div>

			<section className="flex flex-col gap-2">
				<MetaLabel>{t("agentSessions.detail.details")}</MetaLabel>
				<dl className="flex flex-col">
					{session.botName && (
						<DetailRow label={t("agentSessions.detail.bot")}>
							<span className="inline-flex items-center gap-1.5">
								<BotIcon aria-hidden className="size-3.5 shrink-0" />
								{session.botName}
							</span>
						</DetailRow>
					)}
					{session.repositoryUrl && (
						<DetailRow label={t("agentSessions.detail.repository")}>
							{/* Stored normalized as an http(s) URL (`https://host/path`). */}
							<a
								href={session.repositoryUrl}
								target="_blank"
								rel="noopener noreferrer"
								className="block font-mono text-xs underline-offset-4 hover:underline"
							>
								{repository}
							</a>
						</DetailRow>
					)}
					{session.branches?.length ? (
						<DetailRow label={t("agentSessions.detail.branch")}>
							{session.branches.map((branch) => (
								<span key={branch} className="block font-mono text-xs">
									{branch}
								</span>
							))}
						</DetailRow>
					) : null}
					<DetailRow label={t("agentSessions.detail.agentTime")}>
						<span
							className={cn(
								"tabular-nums",
								session.agentTimeMs === null && "text-muted-foreground",
							)}
						>
							{session.agentTimeMs === null
								? unknown
								: formatAgentTime(session.agentTimeMs)}
						</span>
					</DetailRow>
					<DetailRow label={t("agentSessions.detail.when")}>
						{/* A run across midnight shows both dates. */}
						<span className="tabular-nums">
							{endedOn === startedOn ? (
								`${day(startedOn)} ${formatClock(session.startedAt, timezone)}–${session.endedAt ? formatClock(session.endedAt, timezone) : ""}`
							) : (
								<>
									<span className="whitespace-nowrap">
										{day(startedOn)} {formatClock(session.startedAt, timezone)}{" "}
										–
									</span>{" "}
									<span className="whitespace-nowrap">
										{day(endedOn)}{" "}
										{session.endedAt && formatClock(session.endedAt, timezone)}
									</span>
								</>
							)}
						</span>
					</DetailRow>
				</dl>
			</section>

			{usage.length > 0 && totals && (
				<section className="flex flex-col gap-2">
					<MetaLabel>{t("agentSessions.detail.byModel")}</MetaLabel>
					<div className="overflow-x-auto">
						<table className="w-full text-xs whitespace-nowrap tabular-nums">
							<thead className="text-muted-foreground text-[11px]">
								<tr>
									<th className="pb-1.5 text-left font-medium">
										{t("agentSessions.detail.model")}
									</th>
									{[
										t("agentSessions.detail.in"),
										t("agentSessions.detail.out"),
										t("agentSessions.detail.cacheRead"),
										t("agentSessions.detail.cacheWrite"),
									].map((label) => (
										<th
											key={label}
											className="pb-1.5 pl-3 text-right font-medium"
										>
											{label}
										</th>
									))}
								</tr>
							</thead>
							<tbody>
								{usage.map((u) => (
									<tr key={u.model}>
										<td className="py-1 font-mono text-[11px]" title={u.model}>
											{u.model.replace(/^claude-/, "")}
										</td>
										{[
											u.inputTokens,
											u.outputTokens,
											u.cacheReadTokens,
											u.cacheCreationTokens,
										].map((value, i) => (
											// biome-ignore lint/suspicious/noArrayIndexKey: fixed columns
											<td key={i} className="py-1 pl-3 text-right">
												{formatCompactNumber(value)}
											</td>
										))}
									</tr>
								))}
								{/* One session is one agent, so its models add up. */}
								{usage.length > 1 && (
									<tr className="font-semibold">
										<td className="pt-1.5">
											{t("agentSessions.detail.total")}
										</td>
										{[
											totals.inputTokens,
											totals.outputTokens,
											totals.cacheReadTokens,
											totals.cacheCreationTokens,
										].map((value, i) => (
											// biome-ignore lint/suspicious/noArrayIndexKey: fixed columns
											<td key={i} className="pt-1.5 pl-3 text-right">
												{formatCompactNumber(value)}
											</td>
										))}
									</tr>
								)}
							</tbody>
						</table>
					</div>
				</section>
			)}

			{linkedEntries.length > 0 && (
				<section className="flex flex-col gap-2">
					<MetaLabel>{t("agentSessions.detail.workEntries")}</MetaLabel>
					<ul className="-mx-2 flex flex-col">
						{linkedEntries.map((entry) => (
							<li key={entry.id}>
								<LinkedEntry
									entry={entry}
									project={
										entry.projectId
											? projectById.get(entry.projectId)
											: undefined
									}
									timezone={timezone}
									onOpen={() => onOpenEntry(entry)}
								/>
							</li>
						))}
					</ul>
				</section>
			)}

			{refs.length > 0 && (
				<section className="flex flex-col gap-2">
					<MetaLabel>{t("entries.links.githubSection")}</MetaLabel>
					<GithubRefList
						refs={refs}
						totals={githubTotals}
						items={githubItems.data}
					/>
				</section>
			)}

			{otherRefs.length > 0 && (
				<section className="flex flex-col gap-2">
					<MetaLabel>{t("agentSessions.detail.references")}</MetaLabel>
					<ul className="flex flex-col gap-1">
						{otherRefs.map((ref) => (
							<li key={ref} className="font-mono text-xs">
								{ref}
							</li>
						))}
					</ul>
				</section>
			)}
		</div>
	);
}

/**
 * A linked work entry: its title and duration, then when, project, tags.
 * Its issues and pull requests show in the panel's GitHub section below.
 */
function LinkedEntry({
	entry,
	project,
	timezone,
	onOpen,
}: {
	entry: WorkEntry;
	project?: Project;
	timezone: string;
	onOpen: () => void;
}) {
	const { t, i18n } = useTranslation();
	const today = todayInTimezone(timezone);
	return (
		<button
			type="button"
			onClick={onOpen}
			className="hover:bg-muted/60 flex w-full flex-col gap-1.5 rounded-lg px-2 py-2 text-left transition-colors"
		>
			<span className="flex w-full items-start justify-between gap-3">
				<span className="min-w-0 text-sm leading-snug break-words">
					{entry.description}
				</span>
				<span className="text-muted-foreground shrink-0 text-sm tabular-nums">
					{formatDuration(entry.durationMinutes)}
				</span>
			</span>
			<span className="flex flex-wrap items-center gap-x-2 gap-y-1">
				<span className="text-xs tabular-nums">
					{formatDay(entry.entryDate, i18n.language, {
						now: today,
						weekday: "none",
					})}
					{entry.startedAt && entry.endedAt
						? ` ${formatClock(entry.startedAt, timezone)}–${formatClock(entry.endedAt, timezone)}`
						: ""}
				</span>
				<span className="text-muted-foreground inline-flex items-center gap-1.5 text-xs font-medium">
					{project && <ProjectIcon project={project} size={14} />}
					{project?.name ?? t("projects.unassigned")}
				</span>
				{entry.tags.map((tag) => (
					<Badge key={tag} variant="secondary">
						{tag}
					</Badge>
				))}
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

/** One cell of the head card: its icon sits with the label, nothing wraps. */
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
			<p className="text-muted-foreground flex items-center gap-1 text-[11px] font-medium tracking-wider whitespace-nowrap uppercase">
				{icon}
				{label}
			</p>
			<div className="mt-1 text-sm font-medium whitespace-nowrap">{value}</div>
		</div>
	);
}

function DetailRow({
	label,
	children,
}: {
	label: string;
	children: ReactNode;
}) {
	return (
		<div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3 py-1.5 text-sm">
			<dt className="text-muted-foreground">{label}</dt>
			<dd className="min-w-0 break-words">{children}</dd>
		</div>
	);
}
