import {
	type AgentTokenStats,
	formatDuration,
	headlineTokens,
	shiftDays,
	type WorkEntryStats,
} from "@spantail/core";
import { useTranslation } from "react-i18next";

import { AiAgentLabel, aiAgentColor } from "@/components/ai-agent-label";
import { daysInclusive } from "@/components/dashboard/stats-math";
import { Sparkline } from "@/components/home/sparkline";
import { TokenSplit } from "@/components/home/token-split";
import { Card, CardContent } from "@/components/ui/card";
import { formatCompactNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Home's summary: the period's work time with its entry and day counts, and
 * each agent's tokens side by side — never added up across agents. An agent
 * whose usage is unknown reads "Unknown", never 0. Each figure carries a
 * sparkline of its day-by-day trend over the period.
 */
export function HomeSummary({
	work,
	tokens,
	from,
	to,
}: {
	work: WorkEntryStats;
	tokens: AgentTokenStats;
	from: string;
	to: string;
}) {
	const { t } = useTranslation();
	const days = Array.from({ length: daysInclusive(from, to) }, (_, i) =>
		shiftDays(from, i),
	);
	const series = (byDate: Map<string, number>) =>
		days.map((date) => byDate.get(date) ?? 0);
	// Several agent columns need the wider 1:2 split; one sits beside work time
	// 1:1; with no agent activity in the period work time takes the full width.
	const agentCount = tokens.agents.length;
	const multiAgent = agentCount > 1;
	return (
		<div
			className={cn(
				"grid gap-4",
				multiAgent && "lg:grid-cols-3",
				agentCount === 1 && "lg:grid-cols-2",
			)}
		>
			<Card className="[--card-spacing:--spacing(5)]">
				<CardContent className="flex flex-col gap-1">
					<p className="text-muted-foreground text-xs">
						{t("home.summary.workTime")}
					</p>
					<div className="flex items-end justify-between gap-3">
						<p className="font-heading text-2xl font-semibold tabular-nums">
							{formatDuration(work.totalMinutes)}
						</p>
						<Sparkline
							values={series(
								new Map(work.byDate.map((row) => [row.date, row.minutes])),
							)}
							className="text-brand"
						/>
					</div>
					<p className="text-muted-foreground text-xs tabular-nums">
						{t("home.summary.entries", { count: work.entryCount })} ·{" "}
						{t("home.summary.days", { count: work.byDate.length })}
					</p>
				</CardContent>
			</Card>
			{agentCount > 0 && (
				<Card
					className={cn(
						"[--card-spacing:--spacing(5)]",
						multiAgent && "lg:col-span-2",
					)}
				>
					<CardContent className="flex flex-col gap-1">
						<p className="text-muted-foreground text-xs">
							{t("home.summary.tokens")}
						</p>
						<ul
							className={cn(
								"divide-border grid gap-x-5 gap-y-3 sm:divide-x",
								multiAgent && "sm:grid-cols-2",
							)}
						>
							{tokens.agents.map((row) => (
								<li
									key={row.agent.id}
									className="flex min-w-0 flex-col gap-1 sm:pr-5 sm:last:pr-0 sm:[&:nth-child(2n)]:pl-5"
								>
									<div className="flex items-end justify-between gap-3">
										<p className="font-heading text-2xl font-semibold tabular-nums">
											{row.tokens
												? formatCompactNumber(headlineTokens(row.tokens))
												: t("agentSessions.unknown")}
										</p>
										<Sparkline
											values={series(
												new Map(
													row.byDate.map((d) => [
														d.date,
														headlineTokens(d.tokens),
													]),
												),
											)}
											color={aiAgentColor(row.agent.id)}
										/>
									</div>
									<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
										<AiAgentLabel agent={row.agent} className="text-xs" />
										{row.tokens && <TokenSplit totals={row.tokens} />}
									</div>
									{row.partlyUnknown && (
										<p className="text-muted-foreground text-[11px]">
											{t("home.summary.partlyUnknown")}
										</p>
									)}
								</li>
							))}
						</ul>
					</CardContent>
				</Card>
			)}
		</div>
	);
}
