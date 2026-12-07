import { cn } from "@/lib/utils";

/** A small trend line over a zero-filled series (decorative; figures carry the data). */
export function Sparkline({
	values,
	color = "currentColor",
	width = 96,
	height = 28,
	className,
}: {
	values: number[];
	color?: string;
	width?: number;
	height?: number;
	className?: string;
}) {
	if (values.length < 2) return null;
	const max = Math.max(1, ...values);
	const step = width / (values.length - 1);
	const points = values
		.map(
			(v, i) =>
				`${(i * step).toFixed(1)},${(height - 2 - (v / max) * (height - 4)).toFixed(1)}`,
		)
		.join(" ");
	return (
		// biome-ignore lint/a11y/noSvgWithoutTitle: decorative; the figure beside it carries the data
		<svg
			aria-hidden
			width={width}
			height={height}
			viewBox={`0 0 ${width} ${height}`}
			className={cn("shrink-0 overflow-visible", className)}
		>
			<polyline
				points={points}
				fill="none"
				stroke={color}
				strokeWidth={1.5}
				strokeLinejoin="round"
				strokeLinecap="round"
			/>
		</svg>
	);
}
