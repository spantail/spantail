import type { ReactNode } from "react";

/**
 * The card under a detail panel's heading: one value per line, each after a
 * leading icon. The values speak for themselves, so their labels are for
 * screen readers only.
 */
export function MetaCard({ children }: { children: ReactNode }) {
	return (
		<dl className="bg-muted/40 flex flex-col gap-2.5 rounded-xl border px-4 py-3.5">
			{children}
		</dl>
	);
}

/** One line of a {@link MetaCard}; a long value wraps beside its icon. */
export function MetaItem({
	label,
	icon,
	children,
}: {
	label: string;
	icon: ReactNode;
	children: ReactNode;
}) {
	return (
		<div className="flex min-w-0 items-start gap-2.5">
			<dt className="sr-only">{label}</dt>
			<span
				aria-hidden="true"
				className="text-muted-foreground flex h-5 w-4 shrink-0 items-center justify-center"
			>
				{icon}
			</span>
			<dd className="min-w-0 text-sm leading-5 font-medium">{children}</dd>
		</div>
	);
}
