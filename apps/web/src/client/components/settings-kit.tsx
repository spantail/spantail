import { Link } from "@tanstack/react-router";
import { ChevronRightIcon, InfoIcon, MoreHorizontalIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToday } from "@/hooks/use-today";
import { useUserTimezone } from "@/hooks/use-user-timezone";
import { formatInstantDate, formatTimestamp } from "@/lib/format";
import { cn } from "@/lib/utils";

// The building blocks every Settings page is made of: a card (title, one
// sentence, body, and for typed fields a Save row), a status pill, a row's ⋯
// menu, a list with a column header, and the confirmation dialog.

/**
 * A settings card. With `onSubmit` it is a form whose `footer` (the Save
 * row) submits it.
 */
export function SettingsCard({
	title,
	description,
	action,
	footer,
	tone,
	onSubmit,
	children,
}: {
	title?: React.ReactNode;
	description?: React.ReactNode;
	/** Right of the title: a button or a status pill. */
	action?: React.ReactNode;
	footer?: React.ReactNode;
	tone?: "danger";
	onSubmit?: () => void;
	children?: React.ReactNode;
}) {
	const className = cn(
		"bg-card rounded-xl border",
		tone === "danger" ? "border-destructive/30" : "border-border",
	);
	const content = (
		<>
			{(title || action) && (
				<div className="flex items-start justify-between gap-4 px-5 pt-4">
					<div className="min-w-0">
						{title && <h2 className="text-sm font-semibold">{title}</h2>}
						{description && (
							<p className="text-muted-foreground mt-0.5 text-sm">
								{description}
							</p>
						)}
					</div>
					{action && <div className="shrink-0">{action}</div>}
				</div>
			)}
			{children && <div className="px-5 pt-4 pb-5">{children}</div>}
			{!children && (title || action) && <div className="pb-4" />}
			{footer && (
				<div className="border-border bg-muted/30 flex items-center justify-end gap-3 rounded-b-xl border-t px-5 py-3">
					{footer}
				</div>
			)}
		</>
	);
	if (onSubmit) {
		return (
			<form
				className={className}
				onSubmit={(e) => {
					e.preventDefault();
					onSubmit();
				}}
			>
				{content}
			</form>
		);
	}
	return <section className={className}>{content}</section>;
}

/**
 * The Save row of a card with typed fields: "Unsaved changes" and Discard
 * appear with changes, and Save works only then. It submits the card's form.
 */
export function SaveRow({
	dirty,
	pending,
	onDiscard,
	label,
	error,
	disabled,
}: {
	dirty: boolean;
	pending?: boolean;
	onDiscard: () => void;
	label?: string;
	error?: string | null;
	/** Holds Save back even with changes, e.g. while a field is invalid. */
	disabled?: boolean;
}) {
	const { t } = useTranslation();
	return (
		<>
			{error ? (
				<span className="text-destructive mr-auto text-xs">{error}</span>
			) : (
				dirty && (
					<span className="text-muted-foreground mr-auto text-xs">
						{t("settings.save.unsaved")}
					</span>
				)
			)}
			{dirty && (
				<Button type="button" variant="ghost" size="sm" onClick={onDiscard}>
					{t("settings.save.discard")}
				</Button>
			)}
			<Button type="submit" size="sm" disabled={!dirty || pending || disabled}>
				{label ?? t("settings.save.save")}
			</Button>
		</>
	);
}

/** A one-word status: on, needs setup, off, or a neutral outlined label. */
export function StatusPill({
	tone = "muted",
	icon,
	children,
	title,
}: {
	tone?: "ok" | "warn" | "off" | "muted";
	icon?: React.ReactNode;
	children: React.ReactNode;
	title?: string;
}) {
	return (
		<span
			title={title}
			className={cn(
				"inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap [&_svg]:size-2.5",
				tone === "ok" &&
					"bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
				tone === "warn" && "bg-amber-500/15 text-amber-800 dark:text-amber-300",
				tone === "off" && "bg-muted text-muted-foreground",
				tone === "muted" && "border-border text-muted-foreground border",
			)}
		>
			{icon}
			{children}
		</span>
	);
}

export type RowMenuItem =
	| {
			label: string;
			onSelect: () => void;
			danger?: boolean;
			disabled?: boolean;
			/** Why the item is disabled, shown on hover. */
			hint?: string;
	  }
	| "-"
	| false
	| null
	| undefined;

/** A list row's ⋯ menu. Red items cannot be undone. */
export function RowMenu({ items }: { items: RowMenuItem[] }) {
	const { t } = useTranslation();
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button
					variant="ghost"
					size="icon"
					className="text-muted-foreground size-8"
					aria-label={t("settings.rowActions")}
				>
					<MoreHorizontalIcon />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="min-w-48">
				{items.map((item, i) => {
					if (!item) return null;
					// biome-ignore lint/suspicious/noArrayIndexKey: separators have no identity of their own
					if (item === "-") return <DropdownMenuSeparator key={i} />;
					const menuItem = (
						<DropdownMenuItem
							key={item.label}
							variant={item.danger ? "destructive" : "default"}
							disabled={item.disabled}
							onSelect={item.onSelect}
						>
							{item.label}
						</DropdownMenuItem>
					);
					// A disabled item takes no pointer events, so its wrapper shows the hint.
					return item.disabled && item.hint ? (
						<div key={item.label} title={item.hint}>
							{menuItem}
						</div>
					) : (
						menuItem
					);
				})}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/**
 * A list whose rows share one grid (`cols`), under an optional column header.
 * Lists fit the page's width: no table scrolls sideways.
 */
export function SettingsList({
	cols,
	labels,
	children,
}: {
	cols?: string;
	labels?: string[];
	children: React.ReactNode;
}) {
	// A list with columns keeps a minimum width and scrolls sideways on a
	// narrow screen, so the first column never collapses.
	return (
		<div className={cn(cols && "-mx-5 overflow-x-auto px-5")}>
			<div className={cn(cols && "min-w-[28rem]")}>
				{cols && labels && (
					<div
						className="border-border text-muted-foreground grid gap-x-3 border-b pb-2 text-xs font-medium"
						style={{ gridTemplateColumns: cols }}
					>
						{labels.map((label, i) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: column headers are positional
							<span key={i}>{label}</span>
						))}
					</div>
				)}
				<ul className="divide-border divide-y">{children}</ul>
			</div>
		</div>
	);
}

/** A row of a `SettingsList` laid out on its grid. */
export function GridRow({
	cols,
	muted,
	children,
}: {
	cols: string;
	muted?: boolean;
	children: React.ReactNode;
}) {
	return (
		<li
			className={cn(
				"grid items-center gap-x-3 py-2.5 text-sm",
				muted && "text-muted-foreground",
			)}
			style={{ gridTemplateColumns: cols }}
		>
			{children}
		</li>
	);
}

/** An empty list's one line. */
export function EmptyRow({ children }: { children: React.ReactNode }) {
	return <li className="text-muted-foreground py-3 text-sm">{children}</li>;
}

/** A small note under a card's content, with an info mark. */
export function CardNote({
	children,
	icon = true,
}: {
	children: React.ReactNode;
	icon?: boolean;
}) {
	return (
		<p className="text-muted-foreground mt-3 flex items-start gap-1.5 text-xs">
			{icon && <InfoIcon className="mt-px size-3.5 shrink-0" />}
			<span>{children}</span>
		</p>
	);
}

/** An inline link to another settings page. */
export function SettingsLink({
	to,
	children,
}: {
	to: string;
	children: React.ReactNode;
}) {
	return (
		<Link
			to={to}
			className="text-foreground decoration-foreground/20 hover:decoration-foreground font-medium underline underline-offset-4"
		>
			{children}
		</Link>
	);
}

/** A dashed link card to a related settings page, below a page's cards. */
export function SeeAlso({
	to,
	icon,
	children,
}: {
	to: string;
	icon: React.ReactNode;
	children: React.ReactNode;
}) {
	return (
		<Link
			to={to}
			className="border-border text-muted-foreground hover:bg-muted/40 hover:text-foreground flex items-center gap-3 rounded-xl border border-dashed px-4 py-3 text-sm transition-colors [&>svg]:size-4 [&>svg]:shrink-0"
		>
			{icon}
			<span>{children}</span>
			<ChevronRightIcon className="ml-auto size-3.5 shrink-0" />
		</Link>
	);
}

/** The square mark at the start of a credential, provider or app row. */
export function RowIcon({ children }: { children: React.ReactNode }) {
	return (
		<span className="border-border text-muted-foreground flex size-8 shrink-0 items-center justify-center rounded-lg border [&_svg]:size-4">
			{children}
		</span>
	);
}

/**
 * Confirms an action that is hard or impossible to undo: a title, one
 * sentence, Cancel, and a red button; optionally the name to type first.
 * Stays open while `pending`, and closes itself when the action settles.
 */
export function ConfirmDialog({
	open,
	onOpenChange,
	title,
	description,
	confirmLabel,
	onConfirm,
	pending,
	typeToConfirm,
	error,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	description: string;
	confirmLabel: string;
	onConfirm: () => void;
	pending?: boolean;
	typeToConfirm?: string;
	error?: string | null;
}) {
	const { t } = useTranslation();
	const [typed, setTyped] = useState("");
	const ok = !typeToConfirm || typed === typeToConfirm;
	return (
		<AlertDialog
			open={open}
			onOpenChange={(next) => {
				if (!next) setTyped("");
				onOpenChange(next);
			}}
		>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>{title}</AlertDialogTitle>
					<AlertDialogDescription>{description}</AlertDialogDescription>
				</AlertDialogHeader>
				{typeToConfirm && (
					<div className="flex flex-col gap-1.5">
						<Label htmlFor="confirm-type">
							{t("settings.confirm.typeToConfirm", { value: typeToConfirm })}
						</Label>
						<Input
							id="confirm-type"
							className="font-mono"
							autoComplete="off"
							value={typed}
							onChange={(e) => setTyped(e.target.value)}
						/>
					</div>
				)}
				{error && <p className="text-destructive text-sm">{error}</p>}
				<AlertDialogFooter>
					<AlertDialogCancel>{t("settings.confirm.cancel")}</AlertDialogCancel>
					<AlertDialogAction
						className={buttonVariants({ variant: "destructive" })}
						disabled={!ok || pending}
						onClick={(e) => {
							e.preventDefault();
							onConfirm();
						}}
					>
						{confirmLabel}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}

/** A labeled field with an optional hint below it. */
export function Field({
	id,
	label,
	hint,
	error,
	action,
	children,
}: {
	id?: string;
	label: string;
	hint?: React.ReactNode;
	error?: string | null;
	/** Right of the label, e.g. an "Insert data" menu. */
	action?: React.ReactNode;
	children: React.ReactNode;
}) {
	return (
		<div className="flex flex-col gap-1.5">
			<div className="flex items-end justify-between gap-2">
				<Label htmlFor={id}>{label}</Label>
				{action}
			</div>
			{children}
			{error ? (
				<p className="text-destructive text-xs">{error}</p>
			) : (
				hint && <p className="text-muted-foreground text-xs">{hint}</p>
			)}
		</div>
	);
}

/**
 * Account and metadata dates as Settings shows them, in the viewer's
 * language and time zone: a bare day, or a day with its clock time.
 */
export function useSettingsDates() {
	const { i18n } = useTranslation();
	const timezone = useUserTimezone();
	const now = useToday();
	return {
		date: (iso: string) =>
			formatInstantDate(iso, i18n.language, timezone, { now }),
		timestamp: (iso: string) =>
			formatTimestamp(iso, i18n.language, timezone, { now }),
	};
}
