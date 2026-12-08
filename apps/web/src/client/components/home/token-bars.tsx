import type { AiAgentSummary } from "@spantail/core";
import { shiftDays } from "@spantail/core";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { aiAgentColor, aiAgentName } from "@/components/ai-agent-label";
import { daysInclusive } from "@/components/dashboard/stats-math";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import { useToday } from "@/hooks/use-today";
import { formatCompactNumber, formatDateRange, formatDay } from "@/lib/format";
import { cn } from "@/lib/utils";

/** One agent's known tokens per day (`YYYY-MM-DD` → input + output). */
export interface AgentTokenSeries {
	agent: AiAgentSummary;
	byDate: Map<string, number>;
}

// Past this many bars (days × agents) the chart groups by week (from Monday)
// so each agent's bar stays readable.
const MAX_DAILY_BARS = 40;

interface Bucket {
	from: string;
	to: string;
	/** Per series, in order; null when no session's usage is known there. */
	values: Array<number | null>;
}

function buildBuckets(
	series: AgentTokenSeries[],
	from: string,
	to: string,
): { buckets: Bucket[]; weekly: boolean } {
	const weekly = daysInclusive(from, to) * series.length > MAX_DAILY_BARS;
	const buckets: Bucket[] = [];
	for (let bucketFrom = from; bucketFrom <= to; ) {
		// A week bucket runs to Sunday, clipped to the period's ends.
		const toSunday = (7 - new Date(`${bucketFrom}T00:00:00Z`).getUTCDay()) % 7;
		const end = weekly ? shiftDays(bucketFrom, toSunday) : bucketFrom;
		const bucketTo = end < to ? end : to;
		buckets.push({
			from: bucketFrom,
			to: bucketTo,
			values: series.map(({ byDate }) => {
				let sum: number | null = null;
				for (let d = bucketFrom; d <= bucketTo; d = shiftDays(d, 1)) {
					const value = byDate.get(d);
					if (value !== undefined) sum = (sum ?? 0) + value;
				}
				return sum;
			}),
		});
		bucketFrom = shiftDays(bucketTo, 1);
	}
	return { buckets, weekly };
}

/**
 * Tokens per day (or per week over a long period) with one bar per agent side
 * by side — never stacked, so tokens are not added up across agents. A bucket
 * with no known usage has no bar rather than a 0.
 */
export function TokenBars({
	series,
	from,
	to,
	periodLabel,
	title,
	action,
	className,
}: {
	series: AgentTokenSeries[];
	from: string;
	to: string;
	periodLabel: string;
	title: string;
	action?: ReactNode;
	className?: string;
}) {
	const { t, i18n } = useTranslation();
	const today = useToday();
	const { buckets, weekly } = buildBuckets(series, from, to);
	const max = Math.max(
		1,
		...buckets.flatMap((bucket) => bucket.values.map((v) => v ?? 0)),
	);
	const bucketLabel = (bucket: Bucket) =>
		weekly
			? formatDateRange(bucket.from, bucket.to, i18n.language, { now: today })
			: formatDay(bucket.from, i18n.language, { now: today });

	return (
		<Card className={cn("[--card-spacing:--spacing(5)]", className)}>
			<CardHeader className="flex items-center justify-between pb-2">
				<div className="flex items-baseline gap-2">
					<CardTitle className="text-sm font-semibold">{title}</CardTitle>
					<span className="text-muted-foreground text-xs">
						{weekly
							? t("home.daily.weekly", { period: periodLabel })
							: periodLabel}
					</span>
				</div>
				{action}
			</CardHeader>
			<CardContent className="flex flex-1 flex-col">
				{series.length === 0 ? (
					<div className="text-muted-foreground flex min-h-[104px] flex-1 items-center text-sm">
						{t("home.noAgentActivity")}
					</div>
				) : (
					<>
						<div
							className={cn(
								"flex min-h-[104px] flex-1 items-end",
								weekly ? "gap-2" : "gap-[3px]",
							)}
						>
							{buckets.map((bucket) => (
								<Tooltip key={bucket.from}>
									<TooltipTrigger asChild>
										<button
											type="button"
											aria-label={bucketLabel(bucket)}
											className="flex h-full flex-1 items-end gap-px"
										>
											{bucket.values.map((value, i) => {
												const agent = series[i]?.agent;
												if (!agent) return null;
												return (
													<div
														key={agent.id}
														className="flex-1 rounded-[3px]"
														style={
															value
																? {
																		height: `${(value / max) * 100}%`,
																		minHeight: 3,
																		backgroundColor: aiAgentColor(agent.id),
																	}
																: { height: 2 }
														}
													/>
												);
											})}
										</button>
									</TooltipTrigger>
									<TooltipContent>
										<p className="font-medium">{bucketLabel(bucket)}</p>
										{series.map(({ agent }, i) => {
											const value = bucket.values[i];
											return (
												<p key={agent.id} className="tabular-nums">
													{aiAgentName(t, agent)} ·{" "}
													{value == null ? "–" : formatCompactNumber(value)}
												</p>
											);
										})}
									</TooltipContent>
								</Tooltip>
							))}
						</div>
						<div className={cn("mt-1.5 flex", weekly ? "gap-2" : "gap-[3px]")}>
							{buckets.map((bucket) => (
								<div
									key={bucket.from}
									className="text-muted-foreground flex-1 text-center text-[10px] whitespace-nowrap tabular-nums"
								>
									{weekly
										? formatDay(bucket.from, i18n.language, {
												now: today,
												weekday: "none",
											})
										: // Odd days only, like the work time chart.
											Number(bucket.from.slice(8)) % 2 === 1
											? Number(bucket.from.slice(8))
											: ""}
								</div>
							))}
						</div>
						<ul className="text-muted-foreground mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
							{series.map(({ agent }) => (
								<li key={agent.id} className="flex items-center gap-1.5">
									<span
										aria-hidden
										className="size-2 rounded-full"
										style={{ backgroundColor: aiAgentColor(agent.id) }}
									/>
									{aiAgentName(t, agent)}
								</li>
							))}
						</ul>
					</>
				)}
			</CardContent>
		</Card>
	);
}
