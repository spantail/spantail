import {
	type AgentSession,
	agentSessionTokenTotals,
	formatAgentTime,
	formatDuration,
	headlineTokens,
	type Project,
	parseGithubRef,
	repoUrlFromFullName,
	todayInTimezone,
} from "@spantail/core";
import {
	ChevronRightIcon,
	FolderGitIcon,
	GitBranchIcon,
	GitPullRequestIcon,
	HashIcon,
} from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { AgentTypeIcon } from "@/components/agent-icon";
import { AiAgentLabel } from "@/components/ai-agent-label";
import { BotLabel } from "@/components/bot-label";
import { ProjectIcon } from "@/components/project-icon";
import { GitHubIcon } from "@/components/provider-icons";
import { formatClock, formatCompactNumber, formatDay } from "@/lib/format";

/**
 * Read-only body of one V2 agent session (its title is the panel heading):
 * the agent, when it ran,
 * its agent time and tokens per model and kind, and the repository, branches,
 * and references. A quantity the agent has not reported reads "Unknown",
 * never 0. Elapsed time is computed here for display only.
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
	const elapsedMinutes = session.endedAt
		? Math.round(
				(Date.parse(session.endedAt) - Date.parse(session.startedAt)) / 60_000,
			)
		: null;

	return (
		<div className="flex flex-col gap-5">
			{/* The title is the docked panel's heading; the body names the agent. */}
			<div className="flex items-center gap-2.5">
				<span className="bg-brand/12 text-brand flex size-8 shrink-0 items-center justify-center rounded-lg">
					<AgentTypeIcon type={session.product} className="size-4" />
				</span>
				<span className="flex min-w-0 flex-col">
					<span className="text-sm font-medium">
						{t(`agentSessions.agents.${session.product}`)}
					</span>
					{session.agent && (
						<AiAgentLabel
							agent={session.agent}
							className="text-muted-foreground text-xs"
						/>
					)}
					{session.botName && (
						<BotLabel
							name={session.botName}
							className="text-muted-foreground text-xs"
						/>
					)}
				</span>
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
					label={t("agentSessions.detail.date")}
					value={formatDay(
						todayInTimezone(timezone, new Date(session.startedAt)),
						i18n.language,
						{ now: today },
					)}
				/>
				<MetaItem
					label={t("agentSessions.detail.time")}
					value={
						<span className="tabular-nums">
							{formatClock(session.startedAt, timezone)}–
							{session.endedAt ? formatClock(session.endedAt, timezone) : ""}
						</span>
					}
				/>
				<MetaItem
					label={t("agentSessions.detail.elapsed")}
					value={
						<span className="tabular-nums">
							{elapsedMinutes === null
								? unknown
								: formatDuration(elapsedMinutes)}
						</span>
					}
				/>
			</div>

			<section className="flex flex-col gap-2">
				<MetaLabel>{t("agentSessions.detail.usage")}</MetaLabel>
				<div className="bg-muted/40 flex flex-col gap-4 rounded-xl border p-4">
					<div className="divide-border flex divide-x">
						<Stat
							label={t("agentSessions.detail.agentTime")}
							value={
								session.agentTimeMs === null
									? unknown
									: formatAgentTime(session.agentTimeMs)
							}
						/>
						<Stat
							label={t("agentSessions.detail.tokens")}
							value={
								totals ? formatCompactNumber(headlineTokens(totals)) : unknown
							}
						/>
					</div>
					{session.usage?.map((u) => (
						<div
							key={u.model}
							className="border-border/70 flex flex-col border-t pt-2"
						>
							<p className="truncate font-mono text-[13px] font-medium">
								{u.model}
							</p>
							<TokenRow
								label={t("agentSessions.detail.input")}
								value={u.inputTokens}
							/>
							<TokenRow
								label={t("agentSessions.detail.output")}
								value={u.outputTokens}
							/>
							<TokenRow
								label={t("agentSessions.detail.cacheRead")}
								value={u.cacheReadTokens}
							/>
							<TokenRow
								label={t("agentSessions.detail.cacheWrite")}
								value={u.cacheCreationTokens}
							/>
						</div>
					))}
				</div>
			</section>

			{(session.repositoryUrl ||
				session.branches?.length ||
				session.refs?.length) && (
				<section className="flex flex-col gap-2">
					<MetaLabel>{t("agentSessions.detail.references")}</MetaLabel>
					<div className="flex flex-col gap-1.5">
						{session.repositoryUrl && (
							// Stored normalized as an http(s) URL (`https://host/path`).
							<ReferenceCard
								icon={
									session.repositoryUrl.startsWith("https://github.com/")
										? GitHubIcon
										: FolderGitIcon
								}
								href={session.repositoryUrl}
							>
								{session.repositoryUrl.replace(/^https?:\/\//, "")}
							</ReferenceCard>
						)}
						{session.branches?.map((branch) => (
							<ReferenceCard key={`branch:${branch}`} icon={GitBranchIcon}>
								{branch}
							</ReferenceCard>
						))}
						{session.refs?.map((ref) => {
							// References are opaque; only a parsed GitHub reference links.
							const parsed = parseGithubRef(ref);
							return (
								<ReferenceCard
									key={`ref:${ref}`}
									icon={parsed ? GitPullRequestIcon : HashIcon}
									href={
										parsed
											? `${repoUrlFromFullName(parsed.fullName)}/pull/${parsed.number}`
											: undefined
									}
								>
									{parsed ? `${parsed.fullName}#${parsed.number}` : ref}
								</ReferenceCard>
							);
						})}
					</div>
				</section>
			)}

			<div className="flex items-center gap-2 border-t pt-3">
				<MetaLabel>{t("agentSessions.detail.sessionId")}</MetaLabel>
				<span className="text-muted-foreground font-mono text-xs break-all">
					{session.externalSessionId}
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

function MetaItem({ label, value }: { label: string; value: ReactNode }) {
	return (
		<div className="min-w-0">
			<MetaLabel>{label}</MetaLabel>
			<div className="mt-0.5 text-sm font-medium">{value}</div>
		</div>
	);
}

function Stat({ label, value }: { label: string; value: string }) {
	return (
		<div className="flex flex-1 flex-col gap-0.5 px-3 first:pl-0 last:pr-0">
			<p className="text-muted-foreground text-[10px] font-medium tracking-wider uppercase">
				{label}
			</p>
			<p className="font-heading text-lg font-semibold tabular-nums">{value}</p>
		</div>
	);
}

function TokenRow({ label, value }: { label: string; value: number }) {
	return (
		<div className="flex items-center justify-between py-0.5 text-[13px]">
			<span className="text-muted-foreground">{label}</span>
			<span className="tabular-nums">{formatCompactNumber(value)}</span>
		</div>
	);
}

/** A reference row; an external link only when a real URL is derivable. */
function ReferenceCard({
	icon: Icon,
	href,
	children,
}: {
	icon: ComponentType<{ className?: string }>;
	href?: string;
	children: ReactNode;
}) {
	const inner = (
		<>
			<Icon className="text-muted-foreground size-3.5 shrink-0" />
			<span className="min-w-0 flex-1 truncate font-mono text-[13px]">
				{children}
			</span>
			{href && (
				<ChevronRightIcon className="text-muted-foreground/50 size-3.5 shrink-0" />
			)}
		</>
	);
	const className =
		"bg-background flex items-center gap-2.5 rounded-lg border px-3 py-2 text-sm";
	return href ? (
		<a
			href={href}
			target="_blank"
			rel="noopener noreferrer"
			className={`${className} hover:bg-muted/50 transition-colors`}
		>
			{inner}
		</a>
	) : (
		<div className={className}>{inner}</div>
	);
}
