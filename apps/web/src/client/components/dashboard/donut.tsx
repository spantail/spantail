import { formatDuration, formatHours, type Project } from "@spantail/core";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";

import { ProjectIcon } from "@/components/project-icon";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { projectColor } from "@/lib/hue";
import { cn } from "@/lib/utils";

export interface DonutItem {
	key: string;
	label: string;
	/** The item's quantity (minutes by default; see `formatValue`). */
	value: number;
	/** Project/member hue; null falls back to a neutral grey slice. */
	hue: number | null;
	/** The project, when the slice is one; the legend then shows its icon
	 *  instead of a plain swatch. Omitted for non-project donuts (e.g. members). */
	project?: Pick<Project, "name" | "hue" | "iconUrl"> | null;
	/** Shown in the legend instead of a swatch (e.g. a member's avatar). */
	lead?: ReactNode;
	/** Shown in the legend before the share (e.g. an unknown-usage mark). */
	note?: ReactNode;
}

interface DonutProps {
	title: string;
	/** Localized period label, shown in the header and the ring center. */
	periodLabel: string;
	/** Descending by minutes; rendered as ring segments + a legend. */
	items: DonutItem[];
	total: number;
	/** Formats a quantity for the ring center; defaults to decimal hours. */
	formatValue?: (value: number) => string;
	/** Formats the header total; defaults to a duration. */
	formatTotal?: (value: number) => string;
	/** Header control (e.g. a quantity picker); replaces the header total. */
	action?: ReactNode;
	/** Caption under the ring-center total; defaults to the period label. */
	centerCaption?: string;
	/** Shown instead of the ring when there is nothing to chart. */
	empty?: ReactNode;
	/** Shown right after the header total (e.g. an unknown-usage mark). */
	totalNote?: ReactNode;
	/**
	 * The total without the period (the project page): on the header's right,
	 * or beside the title when an `action` takes the right.
	 */
	totalOnly?: boolean;
	className?: string;
}

const SIZE = 168;
const STROKE = 22;

/** Matches the colored markers used elsewhere. */
function sliceColor(hue: number | null): string {
	return hue == null ? "var(--muted-foreground)" : projectColor(hue);
}

/**
 * Share-of-total donut (hand-built SVG, no chart library). The ring center
 * shows the period total in decimal hours — or the hovered slice — and a legend
 * lists each item's share. The SVG is decorative; the legend carries the text.
 */
export function Donut({
	title,
	periodLabel,
	items,
	total,
	formatValue = formatHours,
	formatTotal = formatDuration,
	action,
	centerCaption = periodLabel,
	empty,
	totalNote,
	totalOnly = false,
	className,
}: DonutProps) {
	const { t } = useTranslation();
	const [hover, setHover] = useState<number | null>(null);
	const radius = (SIZE - STROKE) / 2;
	const circumference = 2 * Math.PI * radius;

	const hovered = hover != null ? items[hover] : null;
	const centerValue = hovered ? hovered.value : total;
	const centerLabel = hovered ? hovered.label : centerCaption;

	let offset = 0;

	return (
		<Card className={cn("[--card-spacing:--spacing(5)]", className)}>
			<CardHeader className="flex items-center justify-between pb-2">
				<div className="flex items-baseline gap-2">
					<CardTitle className="text-sm font-semibold">{title}</CardTitle>
					{action &&
						(totalOnly ? (
							<span className="text-muted-foreground inline-flex items-center gap-1 self-center text-sm tabular-nums">
								{formatTotal(total)}
								{totalNote}
							</span>
						) : (
							<span className="text-muted-foreground text-xs">
								{periodLabel}
							</span>
						))}
				</div>
				{action ??
					(totalOnly ? (
						<span className="text-muted-foreground inline-flex items-center gap-1 text-sm tabular-nums">
							{formatTotal(total)}
							{totalNote}
						</span>
					) : (
						<span className="text-muted-foreground text-xs tabular-nums">
							{formatTotal(total)} · {periodLabel}
						</span>
					))}
			</CardHeader>
			<CardContent>
				{items.length === 0 || total === 0 ? (
					// Keep the populated-donut height so the stacked home row (and the
					// height-matched inbox beside it) doesn't collapse on an empty period.
					<div
						className={cn(
							"text-muted-foreground flex items-center text-sm",
							empty && "justify-center",
						)}
						style={{ minHeight: SIZE }}
					>
						{empty ?? t("dashboard.noData")}
					</div>
				) : (
					<div className="flex items-center gap-5">
						<div
							className="relative shrink-0"
							style={{ width: SIZE, height: SIZE }}
						>
							<svg
								width={SIZE}
								height={SIZE}
								viewBox={`0 0 ${SIZE} ${SIZE}`}
								style={{ transform: "rotate(-90deg)" }}
								role="img"
								aria-label={title}
							>
								<circle
									cx={SIZE / 2}
									cy={SIZE / 2}
									r={radius}
									fill="none"
									stroke="var(--muted)"
									strokeWidth={STROKE}
								/>
								{items.map((item, i) => {
									const fraction = item.value / total;
									const dash = fraction * circumference;
									const circle = (
										// biome-ignore lint/a11y/noStaticElementInteractions: decorative slice highlight; the legend carries the data
										<circle
											key={item.key}
											cx={SIZE / 2}
											cy={SIZE / 2}
											r={radius}
											fill="none"
											stroke={sliceColor(item.hue)}
											strokeWidth={hover === i ? STROKE + 3 : STROKE}
											strokeDasharray={`${dash} ${circumference - dash}`}
											strokeDashoffset={-offset * circumference}
											opacity={hover === null || hover === i ? 1 : 0.4}
											style={{ transition: "stroke-width .15s, opacity .15s" }}
											onMouseEnter={() => setHover(i)}
											onMouseLeave={() => setHover(null)}
										/>
									);
									offset += fraction;
									return circle;
								})}
							</svg>
							<div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
								<span className="font-heading text-2xl font-semibold tabular-nums">
									{formatValue(centerValue)}
								</span>
								<span className="text-muted-foreground truncate px-3 text-xs">
									{centerLabel}
								</span>
							</div>
						</div>
						<ul className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm">
							{items.map((item, i) => (
								<li
									key={item.key}
									className="flex items-center gap-2 rounded px-1 py-0.5 transition-colors"
									style={
										hover === i ? { background: "var(--muted)" } : undefined
									}
									onMouseEnter={() => setHover(i)}
									onMouseLeave={() => setHover(null)}
								>
									{item.lead ??
										(item.project ? (
											<ProjectIcon project={item.project} />
										) : (
											<span
												className="size-2.5 shrink-0 rounded-full"
												style={{ background: sliceColor(item.hue) }}
											/>
										))}
									<span className="flex-1 truncate" title={item.label}>
										{item.label}
									</span>
									{item.note}
									<span className="text-muted-foreground tabular-nums">
										{Math.round((item.value / total) * 100)}%
									</span>
								</li>
							))}
						</ul>
					</div>
				)}
			</CardContent>
		</Card>
	);
}
