import { formatDuration, headlineTokens, shiftDays } from "@spantail/core";
import { ChevronRightIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { AiAgentLabel, aiAgentColor } from "@/components/ai-agent-label";
import { daysInclusive } from "@/components/dashboard/stats-math";
import { captureGuideUrl } from "@/components/home/capture-guide";
import { Sparkline } from "@/components/home/sparkline";
import { TokenSplit } from "@/components/home/token-split";
import { Card, CardContent } from "@/components/ui/card";
import { formatCompactNumber } from "@/lib/format";
import type { TokenViews } from "@/lib/session-summary";
import { cn } from "@/lib/utils";
import type { WorkViews } from "@/lib/work-summary";

/**
 * Home's summary: the period's work time with its entry and day counts, and
 * each agent's tokens side by side — never added up across agents. An agent
 * whose usage is unknown reads "Unknown", never 0. Each figure carries a
 * sparkline of its day-by-day trend over the period. A user who has never
 * connected a computer sees how to connect one in place of the tokens.
 */
export function HomeSummary({
	work,
	tokens,
	connected,
	from,
	to,
}: {
	work: WorkViews;
	tokens: TokenViews;
	/** Whether the user has ever had an agent session. */
	connected: boolean;
	from: string;
	to: string;
}) {
	const { t, i18n } = useTranslation();
	const days = Array.from({ length: daysInclusive(from, to) }, (_, i) =>
		shiftDays(from, i),
	);
	const series = (byDate: Map<string, number>) =>
		days.map((date) => byDate.get(date) ?? 0);
	// Several agent columns need the wider 1:2 split; one or none sits beside
	// work time 1:1.
	const multiAgent = tokens.agents.length > 1;
	return (
		<div
			className={cn(
				"grid gap-4",
				multiAgent ? "lg:grid-cols-3" : "lg:grid-cols-2",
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
					{!connected ? (
						<div className="flex flex-col items-start gap-3 py-1">
							<p className="text-muted-foreground text-sm">
								{t("home.summary.connect")}
							</p>
							<a
								href={captureGuideUrl(i18n.language, "connect")}
								target="_blank"
								rel="noopener noreferrer"
								className="inline-flex items-center gap-0.5 text-sm font-medium underline underline-offset-4"
							>
								{t("home.summary.connectGuide")}
								<ChevronRightIcon className="size-3.5" />
							</a>
						</div>
					) : tokens.agents.length === 0 ? (
						<p className="text-muted-foreground py-1 text-sm">
							{t("home.summary.noSessions")}
						</p>
					) : (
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
					)}
				</CardContent>
			</Card>
		</div>
	);
}
