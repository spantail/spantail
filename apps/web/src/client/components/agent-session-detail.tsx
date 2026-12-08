import {
	type AgentSession,
	agentSessionTokenTotals,
	formatAgentTime,
	formatDuration,
	type GithubIssueRef,
	headlineTokens,
	type Project,
	parseGithubRef,
	todayInTimezone,
	type WorkEntry,
} from "@spantail/core";
import { useQuery } from "@tanstack/react-query";
import { FolderGitIcon, GitBranchIcon, HashIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { AgentTypeIcon } from "@/components/agent-icon";
import { AiAgentLabel } from "@/components/ai-agent-label";
import { BotLabel } from "@/components/bot-label";
import { useOptionalEntryDialog } from "@/components/entry-dialog";
import {
	distinctGithubRefs,
	entryGithubRefs,
	GithubRefCard,
	GithubRefChip,
} from "@/components/github-refs";
import { TokenSplit } from "@/components/home/token-split";
import { ProjectIcon } from "@/components/project-icon";
import { GitHubIcon } from "@/components/provider-icons";
import { useProjectsById } from "@/hooks/use-projects";
import { useToday } from "@/hooks/use-today";
import { api } from "@/lib/api";
import { formatClock, formatCompactNumber, formatDay } from "@/lib/format";
import { useWorkspace } from "@/lib/workspace";

/**
 * Read-only body of one V2 agent session (its title is the panel heading):
 * the agent, its project and tokens, the details of the run (bot, repository,
 * branch, agent time, when), tokens per model and kind, the work entries it is
 * linked to, and its GitHub issues and pull requests. A quantity the agent has
 * not reported reads "Unknown", never 0.
 */
export function AgentSessionDetail({
	session,
	project,
	timezone,
}: {
	session: AgentSession;
	/** The session's project, when it has one the viewer can see. */
	project?: Project;
	timezone: string;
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
	// Refs that are not GitHub issues stay visible, unlinked.
	const otherRefs = (session.refs ?? []).filter((ref) => !parseGithubRef(ref));
	const dateLabel = formatDay(
		todayInTimezone(timezone, new Date(session.startedAt)),
		i18n.language,
		{ now: today },
	);

	return (
		<div className="flex flex-col gap-5">
			{/* The title is the docked panel's heading; the body names the agent. */}
			<div className="flex items-center gap-2.5">
				<span className="bg-brand/12 text-brand flex size-8 shrink-0 items-center justify-center rounded-lg">
					<AgentTypeIcon type={session.product} className="size-4" />
				</span>
				{session.agent ? (
					<AiAgentLabel agent={session.agent} className="text-sm font-medium" />
				) : (
					<span className="text-sm font-medium">
						{t(`agentSessions.agents.${session.product}`)}
					</span>
				)}
			</div>

			<div className="bg-muted/40 grid grid-cols-2 gap-4 rounded-xl border p-4">
				<MetaItem
					label={t("agentSessions.detail.project")}
					value={
						session.workspaceId === null ? (
							t("agentSessions.detail.unclassified")
						) : project ? (
							<span className="flex items-center gap-1.5">
								<ProjectIcon project={project} />
								{project.name}
							</span>
						) : (
							t("agentSessions.detail.noProject")
						)
					}
				/>
				<MetaItem
					label={t("agentSessions.detail.tokens")}
					value={
						totals ? (
							<span className="flex flex-wrap items-baseline gap-x-2">
								<span className="tabular-nums">
									{formatCompactNumber(headlineTokens(totals))}
								</span>
								<TokenSplit totals={totals} />
							</span>
						) : (
							unknown
						)
					}
				/>
			</div>

			<section className="flex flex-col gap-2">
				<MetaLabel>{t("agentSessions.detail.details")}</MetaLabel>
				<dl className="flex flex-col gap-2 text-sm">
					{session.botName && (
						<DetailRow label={t("agentSessions.detail.bot")}>
							<BotLabel name={session.botName} />
						</DetailRow>
					)}
					{session.repositoryUrl && (
						<DetailRow label={t("agentSessions.detail.repository")}>
							{/* Stored normalized as an http(s) URL (`https://host/path`). */}
							<a
								href={session.repositoryUrl}
								target="_blank"
								rel="noopener noreferrer"
								className="flex min-w-0 items-center gap-1.5 font-mono text-[13px] underline-offset-4 hover:underline"
							>
								{session.repositoryUrl.startsWith("https://github.com/") ? (
									<GitHubIcon className="size-3.5 shrink-0" decorative />
								) : (
									<FolderGitIcon className="size-3.5 shrink-0" />
								)}
								<span className="truncate">
									{session.repositoryUrl.replace(/^https?:\/\//, "")}
								</span>
							</a>
						</DetailRow>
					)}
					{session.branches?.length ? (
						<DetailRow label={t("agentSessions.detail.branch")}>
							<span className="flex flex-col gap-0.5">
								{session.branches.map((branch) => (
									<span
										key={branch}
										className="flex min-w-0 items-center gap-1.5 font-mono text-[13px]"
									>
										<GitBranchIcon className="text-muted-foreground size-3.5 shrink-0" />
										<span className="truncate">{branch}</span>
									</span>
								))}
							</span>
						</DetailRow>
					) : null}
					<DetailRow label={t("agentSessions.detail.agentTime")}>
						<span className="tabular-nums">
							{session.agentTimeMs === null
								? unknown
								: formatAgentTime(session.agentTimeMs)}
						</span>
					</DetailRow>
					<DetailRow label={t("agentSessions.detail.when")}>
						<span className="tabular-nums">
							{dateLabel} {formatClock(session.startedAt, timezone)}–
							{session.endedAt ? formatClock(session.endedAt, timezone) : ""}
						</span>
					</DetailRow>
				</dl>
			</section>

			{session.usage?.length ? (
				<section className="flex flex-col gap-2">
					<MetaLabel>{t("agentSessions.detail.byModel")}</MetaLabel>
					<div className="overflow-x-auto rounded-xl border">
						<table className="w-full text-[13px] tabular-nums">
							<thead className="bg-muted/40 text-muted-foreground text-[11px]">
								<tr>
									<th className="px-3 py-2 text-left font-medium">
										{t("agentSessions.detail.model")}
									</th>
									<th className="px-2 py-2 text-right font-medium">
										{t("agentSessions.detail.input")}
									</th>
									<th className="px-2 py-2 text-right font-medium">
										{t("agentSessions.detail.output")}
									</th>
									<th className="px-2 py-2 text-right font-medium">
										{t("agentSessions.detail.cacheRead")}
									</th>
									<th className="px-3 py-2 text-right font-medium">
										{t("agentSessions.detail.cacheWrite")}
									</th>
								</tr>
							</thead>
							<tbody>
								{session.usage.map((u) => (
									<tr key={u.model} className="border-t">
										<td className="max-w-40 truncate px-3 py-2 font-mono">
											{u.model}
										</td>
										<td className="px-2 py-2 text-right">
											{formatCompactNumber(u.inputTokens)}
										</td>
										<td className="px-2 py-2 text-right">
											{formatCompactNumber(u.outputTokens)}
										</td>
										<td className="px-2 py-2 text-right">
											{formatCompactNumber(u.cacheReadTokens)}
										</td>
										<td className="px-3 py-2 text-right">
											{formatCompactNumber(u.cacheCreationTokens)}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</section>
			) : null}

			{linkedEntries.length > 0 && (
				<section className="flex flex-col gap-2">
					<MetaLabel>{t("agentSessions.detail.workEntries")}</MetaLabel>
					<ul className="flex flex-col gap-1.5">
						{linkedEntries.map((entry) => (
							<li key={entry.id}>
								<LinkedEntry
									entry={entry}
									project={
										entry.projectId
											? projectById.get(entry.projectId)
											: undefined
									}
									githubRefs={entryGithubRefs(entry)}
									timezone={timezone}
								/>
							</li>
						))}
					</ul>
				</section>
			)}

			{(refs.length > 0 || otherRefs.length > 0) && (
				<section className="flex flex-col gap-2">
					<MetaLabel>{t("agentSessions.detail.references")}</MetaLabel>
					<div className="flex flex-col gap-1.5">
						{refs.map((ref) => (
							<GithubRefCard
								key={`${ref.fullName}#${ref.number}`}
								issue={ref}
							/>
						))}
						{otherRefs.map((ref) => (
							<div
								key={ref}
								className="bg-background flex items-center gap-2.5 rounded-lg border px-3 py-2"
							>
								<HashIcon className="text-muted-foreground size-3.5 shrink-0" />
								<span className="min-w-0 flex-1 truncate font-mono text-[13px]">
									{ref}
								</span>
							</div>
						))}
					</div>
				</section>
			)}
		</div>
	);
}

/** A linked work entry; opens the entry's own view. */
function LinkedEntry({
	entry,
	project,
	githubRefs,
	timezone,
}: {
	entry: WorkEntry;
	project?: Project;
	githubRefs: GithubIssueRef[];
	timezone: string;
}) {
	const { t, i18n } = useTranslation();
	// Opens in the entry panel where the workspace shell provides it; a plain
	// row elsewhere (the Agent activity page).
	const dialog = useOptionalEntryDialog();
	const today = useToday();
	const body = (
		<>
			<span className="flex items-start justify-between gap-3">
				<span className="min-w-0 text-sm leading-snug break-words">
					{entry.description}
				</span>
				<span className="text-muted-foreground shrink-0 text-sm tabular-nums">
					{formatDuration(entry.durationMinutes)}
				</span>
			</span>
			<span className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
				<span className="tabular-nums">
					{formatDay(entry.entryDate, i18n.language, { now: today })}
					{entry.startedAt && entry.endedAt
						? ` ${formatClock(entry.startedAt, timezone)}–${formatClock(entry.endedAt, timezone)}`
						: ""}
				</span>
				<span className="inline-flex items-center gap-1.5">
					{project && <ProjectIcon project={project} size={12} />}
					{project?.name ?? t("projects.unassigned")}
				</span>
				{githubRefs.map((ref) => (
					<GithubRefChip key={`${ref.fullName}#${ref.number}`} issue={ref} />
				))}
			</span>
		</>
	);
	const className =
		"bg-background flex w-full flex-col gap-1 rounded-lg border px-3 py-2 text-left";
	if (!dialog) return <div className={className}>{body}</div>;
	return (
		<button
			type="button"
			onClick={() => dialog.openView(entry)}
			className={`${className} hover:bg-muted/50 transition-colors`}
		>
			{body}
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

function MetaItem({ label, value }: { label: string; value: ReactNode }) {
	return (
		<div className="min-w-0">
			<MetaLabel>{label}</MetaLabel>
			<div className="mt-0.5 text-sm font-medium">{value}</div>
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
		<div className="grid grid-cols-[7rem_minmax(0,1fr)] items-baseline gap-3">
			<dt className="text-muted-foreground text-xs">{label}</dt>
			<dd className="min-w-0">{children}</dd>
		</div>
	);
}
