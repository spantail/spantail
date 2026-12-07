import type { AgentSessionTokenTotals } from "@spantail/core";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { formatCompactNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Input (↓) and output (↑) tokens, compact. */
export function TokenSplit({
	totals,
	className,
}: {
	totals: AgentSessionTokenTotals;
	className?: string;
}) {
	const { t } = useTranslation();
	return (
		<span
			className={cn(
				"text-muted-foreground inline-flex items-center gap-2 text-xs tabular-nums",
				className,
			)}
		>
			<span
				className="inline-flex items-center gap-0.5"
				title={t("agentSessions.detail.input")}
			>
				<ArrowDownIcon aria-hidden className="size-3" />
				<span className="sr-only">{t("agentSessions.detail.input")}</span>
				{formatCompactNumber(totals.inputTokens)}
			</span>
			<span
				className="inline-flex items-center gap-0.5"
				title={t("agentSessions.detail.output")}
			>
				<ArrowUpIcon aria-hidden className="size-3" />
				<span className="sr-only">{t("agentSessions.detail.output")}</span>
				{formatCompactNumber(totals.outputTokens)}
			</span>
		</span>
	);
}
