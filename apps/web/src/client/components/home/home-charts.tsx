import {
	aiAgentDisplayName,
	formatDuration,
	headlineTokens,
	type Project,
} from "@spantail/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { DailyBars } from "@/components/dashboard/daily-bars";
import { Donut, type DonutItem } from "@/components/dashboard/donut";
import {
	buildDailyWindow,
	type DateBucket,
	daysInclusive,
} from "@/components/dashboard/stats-math";
import { TokenBars } from "@/components/home/token-bars";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectLabel,
	SelectSeparator,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatCompactNumber } from "@/lib/format";
import type { TokenViews } from "@/lib/session-summary";
import type { WorkViews } from "@/lib/work-summary";

// The per-project widget's quantity: work time, or one agent's tokens.
const WORK_TIME = "work-time";

/**
 * Home's daily chart (work time, or tokens with one bar per agent) and the
 * per-project widget (work time, or the tokens of one chosen agent). Tokens
 * are never added up across agents.
 */
export function HomeCharts({
	work,
	tokens,
	projects,
	from,
	to,
	periodLabel,
}: {
	work: WorkViews;
	tokens: TokenViews;
	projects: Project[];
	from: string;
	to: string;
	periodLabel: string;
}) {
	const { t } = useTranslation();
	const [dailyMode, setDaily] = useState<"time" | "tokens">("time");
	// Without agent activity in the period there are no tokens to switch to.
	const daily = tokens.agents.length > 0 ? dailyMode : "time";
	const [quantity, setQuantity] = useState<string>(WORK_TIME);
	// A picked agent that drops out of the period falls back to work time.
	const pickedAgent = tokens.agents.find((row) => row.agent.id === quantity);

	const dailyToggle =
		tokens.agents.length > 0 ? (
			<Tabs
				value={daily}
				onValueChange={(value) => setDaily(value as "time" | "tokens")}
			>
				<TabsList className="h-7">
					<TabsTrigger value="time" className="px-2 text-xs">
						{t("home.summary.workTime")}
					</TabsTrigger>
					<TabsTrigger value="tokens" className="px-2 text-xs">
						{t("home.summary.tokens")}
					</TabsTrigger>
				</TabsList>
			</Tabs>
		) : undefined;

	const projectById = new Map(projects.map((p) => [p.id, p]));
	const projectItem = (projectId: string | null, value: number): DonutItem => {
		const project = projectId ? projectById.get(projectId) : undefined;
		return {
			key: projectId ?? "__none__",
			label: projectId
				? (project?.name ?? projectId)
				: t("agentSessions.detail.noProject"),
			value,
			hue: project?.hue ?? null,
			project: project ?? null,
		};
	};
	const donutItems = pickedAgent
		? pickedAgent.byProject.map((row) =>
				projectItem(row.projectId, headlineTokens(row.tokens)),
			)
		: work.byProject.map((row) => projectItem(row.projectId, row.minutes));
	const donutTotal = donutItems.reduce((sum, item) => sum + item.value, 0);

	// One agent gets a two-way switch; several get a picker naming each agent.
	const [onlyAgent] = tokens.agents.length === 1 ? tokens.agents : [];
	const quantitySwitch = onlyAgent && (
		<Tabs
			value={pickedAgent ? quantity : WORK_TIME}
			onValueChange={setQuantity}
		>
			<TabsList className="h-7">
				<TabsTrigger value={WORK_TIME} className="px-2 text-xs">
					{t("home.summary.workTime")}
				</TabsTrigger>
				<TabsTrigger value={onlyAgent.agent.id} className="px-2 text-xs">
					{t("home.summary.tokens")}
				</TabsTrigger>
			</TabsList>
		</Tabs>
	);
	const quantityPicker = (
		<Select
			value={pickedAgent ? quantity : WORK_TIME}
			onValueChange={setQuantity}
		>
			<SelectTrigger
				size="sm"
				className="h-7 max-w-44 text-xs"
				aria-label={t("home.byProject.quantity")}
			>
				<SelectValue />
			</SelectTrigger>
			<SelectContent align="end">
				<SelectItem value={WORK_TIME}>{t("home.summary.workTime")}</SelectItem>
				<SelectSeparator />
				<SelectGroup>
					<SelectLabel>{t("home.summary.tokens")}</SelectLabel>
					{tokens.agents.map((row) => (
						<SelectItem key={row.agent.id} value={row.agent.id}>
							{aiAgentDisplayName(row.agent)}
						</SelectItem>
					))}
				</SelectGroup>
			</SelectContent>
		</Select>
	);

	return (
		<div className="grid gap-4 lg:grid-cols-5">
			{daily === "time" ? (
				<DailyBars
					title={t("home.daily.title")}
					daily={buildDailyWindow(
						new Map<string, DateBucket>(
							work.byDate.map((row) => [row.date, row]),
						),
						from,
						daysInclusive(from, to),
					)}
					total={work.totalMinutes}
					periodLabel={periodLabel}
					action={dailyToggle}
					legend={t("home.summary.workTime")}
					className="lg:col-span-3"
				/>
			) : (
				<TokenBars
					title={t("home.daily.title")}
					series={tokens.agents.map((row) => ({
						agent: row.agent,
						byDate: new Map(
							row.byDate.map((d) => [d.date, headlineTokens(d.tokens)]),
						),
					}))}
					from={from}
					to={to}
					periodLabel={periodLabel}
					action={dailyToggle}
					className="lg:col-span-3"
				/>
			)}
			<Donut
				title={t("dashboard.byProject")}
				periodLabel={periodLabel}
				items={donutItems}
				total={donutTotal}
				formatValue={pickedAgent ? formatCompactNumber : formatDuration}
				centerCaption={
					pickedAgent ? t("home.summary.tokens") : t("home.summary.workTime")
				}
				action={tokens.agents.length > 1 ? quantityPicker : quantitySwitch}
				className="lg:col-span-2"
			/>
		</div>
	);
}
