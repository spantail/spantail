import {
	type AgentActivityRow,
	type AiAgentSummary,
	shiftDays,
} from "@spantail/core";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { AiAgentLabel, aiAgentColor } from "@/components/ai-agent-label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { formatCompactNumber } from "@/lib/format";

/** One agent's tokens within a card. A count is null when it is unknown. */
export interface AgentTokens {
	agent: AiAgentSummary;
	inputTokens: number | null;
	outputTokens: number | null;
	/** Input plus output per local day; null: only unknown activity that day. */
	byDate: Map<string, number | null>;
}

const addKnown = (a: number | null, b: number | null) =>
	a === null ? b : b === null ? a : a + b;

/**
 * Folds rows into one entry per agent, never adding up across agents. The
 * agents come most tokens first.
 */
export function tokensByAgent(
	rows: AgentActivityRow[],
	agents: Map<string, AiAgentSummary>,
): AgentTokens[] {
	const byAgent = new Map<string, AgentTokens>();
	for (const row of rows) {
		const agent = agents.get(row.agentId);
		if (!agent) continue;
		let entry = byAgent.get(row.agentId);
		if (!entry) {
			entry = {
				agent,
				inputTokens: null,
				outputTokens: null,
				byDate: new Map(),
			};
			byAgent.set(row.agentId, entry);
		}
		entry.inputTokens = addKnown(entry.inputTokens, row.inputTokens);
		entry.outputTokens = addKnown(entry.outputTokens, row.outputTokens);
		const day = addKnown(row.inputTokens, row.outputTokens);
		entry.byDate.set(
			row.date,
			addKnown(entry.byDate.get(row.date) ?? null, day),
		);
	}
	return [...byAgent.values()].sort(
		(a, b) => total(b) - total(a) || a.agent.id.localeCompare(b.agent.id),
	);
}

const total = (entry: AgentTokens) =>
	(entry.inputTokens ?? 0) + (entry.outputTokens ?? 0);

/**
 * A card of the Agent activity page: one agent's input and output tokens and
 * their daily trend. When several agents ran, a picker switches between them,
 * since tokens are never added up across agents.
 */
export function AgentActivityCard({
	title,
	tokens,
	from,
	to,
	showAgent = true,
	footer,
	active = false,
}: {
	title?: React.ReactNode;
	tokens: AgentTokens[];
	from: string;
	to: string;
	/** Off on an agent's own card, whose title is the agent. */
	showAgent?: boolean;
	footer?: React.ReactNode;
	/** Marks the card whose filter is applied below it. */
	active?: boolean;
}) {
	const { t } = useTranslation();
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const selected =
		tokens.find((entry) => entry.agent.id === selectedId) ?? tokens[0];
	if (!selected) return null;
	const unknown = t("agentSessions.unknown");
	const sum = addKnown(selected.inputTokens, selected.outputTokens);

	return (
		<section
			data-active={active ? "" : undefined}
			className="bg-card has-[a:hover]:bg-muted/40 has-[[data-card-target]:hover]:bg-muted/40 data-[active]:border-primary data-[active]:ring-primary/30 relative flex min-w-0 flex-col gap-3 rounded-xl border p-4 transition-colors data-[active]:ring-2"
		>
			<div className="flex min-h-8 items-center justify-between gap-2">
				{title && (
					<div className="flex min-w-0 items-center gap-2 font-medium">
						{title}
					</div>
				)}
				{showAgent &&
					(tokens.length > 1 ? (
						<Select
							value={selected.agent.id}
							onValueChange={(id) => setSelectedId(id)}
						>
							<SelectTrigger
								size="sm"
								className="relative z-10 max-w-[60%] text-xs"
								aria-label={t("agentActivity.agent")}
							>
								<SelectValue />
							</SelectTrigger>
							<SelectContent position="popper" align="end">
								{tokens.map((entry) => (
									<SelectItem key={entry.agent.id} value={entry.agent.id}>
										<AiAgentLabel agent={entry.agent} />
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					) : (
						<AiAgentLabel
							agent={selected.agent}
							className="text-muted-foreground text-xs"
						/>
					))}
			</div>
			<div className="flex items-end justify-between gap-3">
				<div className="flex min-w-0 flex-col gap-1">
					<p className="font-heading text-2xl font-semibold tabular-nums">
						{sum === null ? unknown : formatCompactNumber(sum)}
					</p>
					<p className="text-muted-foreground flex gap-3 text-xs tabular-nums">
						<span className="inline-flex items-center gap-0.5">
							<ArrowDownIcon aria-hidden className="size-3" />
							<span className="sr-only">{t("agentActivity.input")}</span>
							{selected.inputTokens === null
								? unknown
								: formatCompactNumber(selected.inputTokens)}
						</span>
						<span className="inline-flex items-center gap-0.5">
							<ArrowUpIcon aria-hidden className="size-3" />
							<span className="sr-only">{t("agentActivity.output")}</span>
							{selected.outputTokens === null
								? unknown
								: formatCompactNumber(selected.outputTokens)}
						</span>
					</p>
				</div>
				<Sparkline
					byDate={selected.byDate}
					from={from}
					to={to}
					color={aiAgentColor(selected.agent.id)}
				/>
			</div>
			{footer && (
				<div className="text-muted-foreground flex min-w-0 flex-wrap items-center gap-1.5 border-t pt-3 text-xs">
					{footer}
				</div>
			)}
		</section>
	);
}

const SPARK_WIDTH = 120;
const SPARK_HEIGHT = 32;

/**
 * Daily input plus output over the period. A day with no activity is 0; a day
 * with only unknown tokens breaks the line instead of reading as 0.
 */
function Sparkline({
	byDate,
	from,
	to,
	color,
}: {
	byDate: Map<string, number | null>;
	from: string;
	to: string;
	color: string;
}) {
	const values: Array<number | null> = [];
	for (let day = from; day <= to; day = shiftDays(day, 1)) {
		values.push(byDate.has(day) ? (byDate.get(day) ?? null) : 0);
	}
	const max = Math.max(1, ...values.map((v) => v ?? 0));
	const step = values.length > 1 ? SPARK_WIDTH / (values.length - 1) : 0;
	let path = "";
	let pen = false;
	values.forEach((value, i) => {
		if (value === null) {
			pen = false;
			return;
		}
		const x = (i * step).toFixed(1);
		const y = (SPARK_HEIGHT - 1 - (value / max) * (SPARK_HEIGHT - 2)).toFixed(
			1,
		);
		path += `${pen ? "L" : "M"}${x} ${y}`;
		pen = true;
	});
	return (
		<svg
			aria-hidden="true"
			width={SPARK_WIDTH}
			height={SPARK_HEIGHT}
			viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`}
			className="shrink-0 overflow-visible"
		>
			<path
				d={path}
				fill="none"
				stroke={color}
				strokeWidth={1.5}
				strokeLinejoin="round"
				strokeLinecap="round"
			/>
		</svg>
	);
}
