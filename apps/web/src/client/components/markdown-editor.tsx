import { Bold, Code, Italic, Link, List, type LucideIcon } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { MarkdownView } from "@/components/markdown-view";
import { isSubmitShortcut } from "@/lib/keyboard";
import {
	applyMarkdownFormat,
	type MarkdownFormat,
} from "@/lib/markdown-format";
import { cn } from "@/lib/utils";

const TOOLBAR: { format: MarkdownFormat; icon: LucideIcon }[] = [
	{ format: "bold", icon: Bold },
	{ format: "italic", icon: Italic },
	{ format: "code", icon: Code },
	{ format: "link", icon: Link },
	{ format: "list", icon: List },
];

/** Cmd/Ctrl + key shortcuts for the inline formats. */
const SHORTCUTS: Record<string, MarkdownFormat> = { b: "bold", i: "italic" };

/**
 * A bordered markdown editor card with a Write/Preview toggle, a formatting
 * toolbar (plus Cmd/Ctrl+B / I) that inserts markdown syntax around the
 * selection, and an optional footer slot. The editor owns its chrome strings;
 * each caller passes its own placeholder. Used by every markdown-capable text
 * field: entry and report notes, the report-send message, and comments.
 */
export function MarkdownEditor({
	id,
	value,
	onChange,
	placeholder,
	rows = 3,
	maxLength,
	autoFocus = false,
	previewVariant = "compact",
	footer,
	onSubmitShortcut,
}: {
	/** Forwarded to the textarea so a `<Label htmlFor>` can target it. */
	id?: string;
	value: string;
	onChange: (value: string) => void;
	placeholder?: string;
	rows?: number;
	maxLength?: number;
	autoFocus?: boolean;
	previewVariant?: "compact" | "report";
	footer?: ReactNode;
	/** Called on Cmd/Ctrl+Enter in the textarea (never mid-IME-composition);
	 *  the caller decides whether a submit is currently allowed. */
	onSubmitShortcut?: () => void;
}) {
	const { t } = useTranslation();
	const [tab, setTab] = useState<"write" | "preview">("write");
	const textareaRef = useRef<HTMLTextAreaElement>(null);
	// The selection to restore once the formatted value has rendered.
	const pendingSelection = useRef<{ start: number; end: number } | null>(null);

	useLayoutEffect(() => {
		const sel = pendingSelection.current;
		if (sel && textareaRef.current) {
			textareaRef.current.setSelectionRange(sel.start, sel.end);
			pendingSelection.current = null;
		}
	});

	function format(f: MarkdownFormat) {
		const el = textareaRef.current;
		if (!el) return;
		const next = applyMarkdownFormat(
			{ value, start: el.selectionStart, end: el.selectionEnd },
			f,
		);
		el.focus();
		if (maxLength !== undefined && next.value.length > maxLength) return;
		pendingSelection.current = { start: next.start, end: next.end };
		onChange(next.value);
	}

	return (
		<div className="bg-card min-w-0 flex-1 overflow-hidden rounded-xl border">
			<div className="border-border flex flex-wrap items-center gap-1 border-b px-2 pt-2">
				{(["write", "preview"] as const).map((tabId) => (
					<button
						key={tabId}
						type="button"
						onClick={() => setTab(tabId)}
						className={cn(
							"rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
							tab === tabId
								? "bg-secondary text-foreground"
								: "text-muted-foreground hover:text-foreground",
						)}
					>
						{t(`markdownEditor.${tabId}`)}
					</button>
				))}
				{tab === "write" && (
					<div className="ml-auto flex items-center">
						{TOOLBAR.map(({ format: f, icon: Icon }) => (
							<button
								key={f}
								type="button"
								aria-label={t(`markdownEditor.toolbar.${f}`)}
								title={t(`markdownEditor.toolbar.${f}`)}
								// Keep the textarea focused so its selection stays visible.
								onMouseDown={(e) => e.preventDefault()}
								onClick={() => format(f)}
								className="text-muted-foreground hover:text-foreground hover:bg-secondary rounded-md p-1.5 transition-colors"
							>
								<Icon className="size-4" />
							</button>
						))}
					</div>
				)}
			</div>
			{tab === "write" ? (
				<textarea
					ref={textareaRef}
					id={id}
					value={value}
					onChange={(e) => onChange(e.target.value)}
					onKeyDown={(e) => {
						const shortcut =
							(e.metaKey || e.ctrlKey) &&
							!e.altKey &&
							!e.shiftKey &&
							SHORTCUTS[e.key.toLowerCase()];
						if (shortcut) {
							e.preventDefault();
							format(shortcut);
							return;
						}
						if (
							onSubmitShortcut &&
							isSubmitShortcut(e) &&
							// Safari fires the IME-confirming keydown after
							// compositionend, so isComposing is false; keyCode 229
							// still marks it.
							!e.nativeEvent.isComposing &&
							e.keyCode !== 229
						) {
							e.preventDefault();
							onSubmitShortcut();
						}
					}}
					rows={rows}
					maxLength={maxLength}
					// biome-ignore lint/a11y/noAutofocus: opt-in via prop for inline editors.
					autoFocus={autoFocus}
					placeholder={placeholder}
					className="placeholder:text-muted-foreground block w-full resize-none border-0 bg-transparent px-3.5 py-3 text-sm leading-relaxed outline-none"
				/>
			) : (
				<div className="min-h-[88px] px-3.5 py-3 text-sm leading-relaxed">
					{value.trim() === "" ? (
						<p className="text-muted-foreground italic">
							{t("markdownEditor.previewEmpty")}
						</p>
					) : (
						<MarkdownView markdown={value} variant={previewVariant} />
					)}
				</div>
			)}
			{footer && (
				<div className="border-border flex items-center justify-between gap-2 border-t px-3 py-2">
					{footer}
				</div>
			)}
		</div>
	);
}
