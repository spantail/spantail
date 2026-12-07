import {
	type AgentTokenStats,
	formatDuration,
	headlineTokens,
	type WorkEntryStats,
} from "@spantail/core";
import { useTranslation } from "react-i18next";

import { AiAgentLabel } from "@/components/ai-agent-label";
import { TokenSplit } from "@/components/home/token-split";
import { Card, CardContent } from "@/components/ui/card";
import { formatCompactNumber } from "@/lib/format";

/**
 * Home's summary: the period's work time with its entry and day counts, and
 * each agent's tokens side by side — never added up across agents. An agent
 * whose usage is unknown reads "Unknown", never 0.
 */
export function HomeSummary({
	work,
	tokens,
}: {
	work: WorkEntryStats;
	tokens: AgentTokenStats;
}) {
	const { t } = useTranslation();
	return (
		<div className="grid gap-4 lg:grid-cols-3">
			<Card className="[--card-spacing:--spacing(5)]">
				<CardContent className="flex flex-col gap-1">
					<p className="text-muted-foreground text-xs">
						{t("home.summary.workTime")}
					</p>
					<p className="font-heading text-2xl font-semibold tabular-nums">
						{formatDuration(work.totalMinutes)}
					</p>
					<p className="text-muted-foreground text-xs tabular-nums">
						{t("home.summary.entries", { count: work.entryCount })} ·{" "}
						{t("home.summary.days", { count: work.byDate.length })}
					</p>
				</CardContent>
			</Card>
			<Card className="[--card-spacing:--spacing(5)] lg:col-span-2">
				<CardContent className="flex flex-col gap-1">
					<p className="text-muted-foreground text-xs">
						{t("home.summary.tokens")}
					</p>
					{tokens.agents.length === 0 ? (
						<p className="text-muted-foreground py-2 text-sm">
							{t("home.noAgentActivity")}
						</p>
					) : (
						<ul className="divide-border grid gap-x-5 gap-y-3 sm:grid-cols-2 sm:divide-x">
							{tokens.agents.map((row) => (
								<li
									key={row.agent.id}
									className="flex min-w-0 flex-col gap-1 sm:pr-5 sm:last:pr-0 sm:[&:nth-child(2n)]:pl-5"
								>
									<p className="font-heading text-2xl font-semibold tabular-nums">
										{row.tokens
											? formatCompactNumber(headlineTokens(row.tokens))
											: t("agentSessions.unknown")}
									</p>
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
