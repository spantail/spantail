/** How many rows a tab lists, next to its label. */
export function CountPill({ count }: { count: number }) {
	return (
		<span className="bg-muted text-muted-foreground flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold tabular-nums">
			{count}
		</span>
	);
}
