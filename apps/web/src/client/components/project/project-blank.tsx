import { CheckIcon, ChevronRightIcon } from "lucide-react";

import { cn } from "@/lib/utils";

/** An action of a blank state: a link-style button. */
interface BlankAction {
	label: string;
	onClick: () => void;
}

/** A step of a blank state's checklist; `done` ticks it off. */
interface BlankItem {
	text: string;
	note?: string;
	done?: boolean;
	action?: BlankAction;
}

export interface BlankCopy {
	title: string;
	text?: string;
	items?: BlankItem[];
	actions?: BlankAction[];
}

/**
 * Why a card or tab of the project page is empty: a title, an optional
 * explanation and checklist, and the actions this viewer can take. A card
 * (`size="card"`) shows a quiet one-liner; a tab a fuller note.
 */
export function ProjectBlank({
	title,
	text,
	items,
	actions,
	size = "tab",
}: BlankCopy & { size?: "tab" | "card" }) {
	return (
		<div
			className={cn(
				"flex flex-col items-center text-center",
				size === "tab" ? "gap-2 py-14" : "gap-1.5",
			)}
		>
			<p
				className={cn(
					"text-sm",
					size === "tab"
						? "text-foreground font-medium"
						: "text-muted-foreground",
				)}
			>
				{title}
			</p>
			{text && <p className="text-muted-foreground max-w-md text-sm">{text}</p>}
			{items && items.length > 0 && (
				<ol
					className={cn(
						"mt-2 flex max-w-md flex-col gap-2.5 text-sm",
						items.length > 1 ? "text-left" : "items-center text-center",
					)}
				>
					{items.map((item, i) => (
						<li key={item.text} className="flex gap-2.5">
							{items.length > 1 && (
								<span className="text-muted-foreground mt-px flex size-5 shrink-0 items-center justify-center rounded-full border text-[11px] tabular-nums">
									{item.done ? <CheckIcon className="size-3" /> : i + 1}
								</span>
							)}
							<span
								className={cn(
									"flex flex-col gap-0.5",
									items.length > 1 ? "items-start" : "items-center",
								)}
							>
								<span className={cn(item.done && "text-muted-foreground")}>
									{item.text}
								</span>
								{item.note && (
									<span className="text-muted-foreground text-xs">
										{item.note}
									</span>
								)}
								{item.action && <BlankLink action={item.action} />}
							</span>
						</li>
					))}
				</ol>
			)}
			{actions && actions.length > 0 && (
				<div className="mt-1 flex flex-wrap justify-center gap-x-5 gap-y-1">
					{actions.map((action) => (
						<BlankLink key={action.label} action={action} />
					))}
				</div>
			)}
		</div>
	);
}

function BlankLink({ action }: { action: BlankAction }) {
	return (
		<button
			type="button"
			onClick={action.onClick}
			className="decoration-foreground/20 hover:decoration-foreground inline-flex items-center gap-0.5 text-sm font-medium whitespace-nowrap underline underline-offset-4"
		>
			{action.label}
			<ChevronRightIcon className="size-3.5" />
		</button>
	);
}
