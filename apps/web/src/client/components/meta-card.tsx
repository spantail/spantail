import type { ReactNode } from "react";

import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@/components/ui/tooltip";

/**
 * The card under a detail panel's heading: an optional project line on top,
 * then one or two figures side by side. The values speak for themselves, so
 * their labels are for screen readers, and shown on hovering a figure's icon.
 */
export function MetaCard({
	project,
	children,
}: {
	/** A line on top: a {@link MetaProject}, or the GitHub panel's repository. */
	project?: ReactNode;
	children: ReactNode;
}) {
	return (
		<div className="bg-muted/30 overflow-hidden rounded-xl border">
			{project}
			<dl className="divide-border grid auto-cols-fr grid-flow-col divide-x">
				{children}
			</dl>
		</div>
	);
}

/** The project line of a {@link MetaCard}; a long name wraps beside its icon. */
export function MetaProject({
	label,
	icon,
	children,
}: {
	label: string;
	icon: ReactNode;
	children: ReactNode;
}) {
	return (
		<div className="flex min-w-0 items-center gap-2 border-b px-4 py-2.5 text-sm font-medium">
			<span className="sr-only">{label}: </span>
			<span
				aria-hidden="true"
				className="text-muted-foreground flex w-4 shrink-0 items-center justify-center"
			>
				{icon}
			</span>
			<span className="min-w-0 break-words">{children}</span>
		</div>
	);
}

/**
 * One figure of a {@link MetaCard}: a bold value with an optional muted second
 * line after a leading icon, which names the value on hover. A missing value
 * (null) shows a quiet "—".
 */
export function MetaFig({
	label,
	icon,
	value,
	sub,
}: {
	label: string;
	icon: ReactNode;
	value: ReactNode | null;
	sub?: ReactNode;
}) {
	return (
		<div className="flex min-w-0 items-start gap-2.5 px-4 py-3">
			{/* The label on hover; screen readers read it from the <dt> instead. */}
			<Tooltip>
				<TooltipTrigger asChild>
					<span
						aria-hidden="true"
						className="text-muted-foreground flex h-6 w-4 shrink-0 items-center justify-center"
					>
						{icon}
					</span>
				</TooltipTrigger>
				<TooltipContent>{label}</TooltipContent>
			</Tooltip>
			<div className="min-w-0">
				<dt className="sr-only">{label}</dt>
				<dd>
					{value != null ? (
						<span className="block text-[15px] leading-6 font-semibold tabular-nums">
							{value}
						</span>
					) : (
						<span className="text-muted-foreground block text-[15px] leading-6">
							—
						</span>
					)}
					{sub && (
						<span className="text-muted-foreground block text-xs leading-4 tabular-nums">
							{sub}
						</span>
					)}
				</dd>
			</div>
		</div>
	);
}
