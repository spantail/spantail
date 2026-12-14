import { cn } from "@/lib/utils";

/** How many rows a tab lists, next to its label; stronger on the selected tab. */
export function CountPill({
	count,
	selected,
}: {
	count: number;
	selected?: boolean;
}) {
	return (
		<span
			className={cn(
				"min-w-5 rounded-full px-1.5 py-px text-center text-[11px] leading-4 font-semibold tabular-nums",
				selected
					? "bg-foreground/10 text-foreground"
					: "bg-muted text-muted-foreground",
			)}
		>
			{count}
		</span>
	);
}
