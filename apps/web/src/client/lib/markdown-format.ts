/** A formatting action offered by the markdown editor toolbar. */
export type MarkdownFormat = "bold" | "italic" | "code" | "link" | "list";

/** A textarea's text plus its selection (`start` ≤ `end`, string offsets). */
export interface TextSelection {
	value: string;
	start: number;
	end: number;
}

/**
 * Applies a markdown formatting action to the selected text and returns the new
 * text and the selection to restore. Bold, italic, and inline code toggle:
 * applying one to a selection already wrapped in it removes the markers.
 */
export function applyMarkdownFormat(
	sel: TextSelection,
	format: MarkdownFormat,
): TextSelection {
	switch (format) {
		case "bold":
			return toggleEmphasis(sel, 2);
		case "italic":
			return toggleEmphasis(sel, 1);
		case "code":
			return sel.value.slice(sel.start, sel.end).includes("\n")
				? fenceBlock(sel)
				: toggleInlineCode(sel);
		case "link":
			return insertLink(sel);
		case "list":
			return toggleList(sel);
	}
}

/** Lengths of the runs of `char` immediately before and after the selection. */
function runsAround(
	{ value, start, end }: TextSelection,
	char: string,
): [number, number] {
	let before = 0;
	while (value[start - before - 1] === char) before++;
	let after = 0;
	while (value[end + after] === char) after++;
	return [before, after];
}

/** Length of the longest run of backticks in `text`. */
function longestBacktickRun(text: string): number {
	return Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
}

function wrap(
	{ value, start, end }: TextSelection,
	marker: string,
): TextSelection {
	return {
		value: `${value.slice(0, start)}${marker}${value.slice(start, end)}${marker}${value.slice(end)}`,
		start: start + marker.length,
		end: end + marker.length,
	};
}

function unwrap(
	{ value, start, end }: TextSelection,
	n: number,
): TextSelection {
	return {
		value:
			value.slice(0, start - n) +
			value.slice(start, end) +
			value.slice(end + n),
		start: start - n,
		end: end - n,
	};
}

/**
 * Bold (`**`, n = 2) or italic (`*`, n = 1). Asterisks, unlike underscores,
 * also emphasize inside a word. The surrounding asterisk runs tell the two
 * apart, so `***x***` (both) toggles either one off independently.
 */
function toggleEmphasis(selection: TextSelection, n: 1 | 2): TextSelection {
	const sel = trimSelection(selection);
	const depth = Math.min(...runsAround(sel, "*"));
	const applied = n === 2 ? depth >= 2 : depth % 2 === 1;
	return applied ? unwrap(sel, n) : wrap(sel, "*".repeat(n));
}

/** Narrows the selection past leading/trailing whitespace: emphasis markers
 *  next to whitespace are not delimiters (`** x **` stays literal), and a code
 *  span strips the edge spaces it encloses. */
function trimSelection(sel: TextSelection): TextSelection {
	const text = sel.value.slice(sel.start, sel.end);
	const trimmed = text.trim();
	if (trimmed === "") return sel;
	const start = sel.start + text.indexOf(trimmed);
	return { ...sel, start, end: start + trimmed.length };
}

/** Wraps in backticks longer than any run inside the selection (padding with
 *  a space when it starts or ends with one), so the content can't close the
 *  span early; matching runs around the selection are removed instead. */
function toggleInlineCode(selection: TextSelection): TextSelection {
	const sel = trimSelection(selection);
	const [before, after] = runsAround(sel, "`");
	if (before > 0 && before === after) return unwrap(sel, before);
	// A span padded below: backticks and a space on each side of the selection.
	const { value, start, end } = sel;
	if (value[start - 1] === " " && value[end] === " ") {
		const [b, a] = runsAround({ value, start: start - 1, end: end + 1 }, "`");
		if (b > 0 && b === a) return unwrap(sel, b + 1);
	}
	const text = sel.value.slice(sel.start, sel.end);
	const ticks = "`".repeat(longestBacktickRun(text) + 1);
	const pad = text.startsWith("`") || text.endsWith("`") ? " " : "";
	return {
		value: `${value.slice(0, start)}${ticks}${pad}${text}${pad}${ticks}${value.slice(end)}`,
		start: start + ticks.length + pad.length,
		end: end + ticks.length + pad.length,
	};
}

/** Wraps a multi-line selection in a fenced code block on lines of its own,
 *  with a fence longer than any backtick run inside it. */
function fenceBlock({ value, start, end }: TextSelection): TextSelection {
	const body = value.slice(start, end);
	const fence = "`".repeat(Math.max(3, longestBacktickRun(body) + 1));
	const before = start === 0 || value[start - 1] === "\n" ? "" : "\n";
	const after = end === value.length || value[end] === "\n" ? "" : "\n";
	const open = `${before}${fence}\n`;
	// A selection of whole lines already ends in the closing fence's newline.
	const close = `${body.endsWith("\n") ? "" : "\n"}${fence}`;
	return {
		value: `${value.slice(0, start)}${open}${body}${close}${after}${value.slice(end)}`,
		start: start + open.length,
		end: start + open.length + body.length,
	};
}

/** `[text](url)` with the `url` placeholder selected, ready to be typed over;
 *  with no selection the caret lands inside the brackets instead. */
function insertLink({ value, start, end }: TextSelection): TextSelection {
	const text = value.slice(start, end);
	const next = `${value.slice(0, start)}[${text}](url)${value.slice(end)}`;
	if (text === "") return { value: next, start: start + 1, end: start + 1 };
	const urlStart = start + text.length + 3;
	return { value: next, start: urlStart, end: urlStart + 3 };
}

/** Prefixes every line the selection touches with `- `, or removes the prefix
 *  when all of those lines already carry it. A range selection then spans the
 *  affected lines; a caret moves to the end of its line. */
function toggleList({ value, start, end }: TextSelection): TextSelection {
	// lastIndexOf clamps a negative fromIndex to 0, so guard the first line.
	const lineStart = start === 0 ? 0 : value.lastIndexOf("\n", start - 1) + 1;
	const nl = value.indexOf(
		"\n",
		end > start && value[end - 1] === "\n" ? end - 1 : end,
	);
	const lineEnd = nl === -1 ? value.length : nl;
	const lines = value.slice(lineStart, lineEnd).split("\n");
	const listed = lines.every((l) => l.startsWith("- "));
	const block = lines.map((l) => (listed ? l.slice(2) : `- ${l}`)).join("\n");
	const blockEnd = lineStart + block.length;
	return {
		value: value.slice(0, lineStart) + block + value.slice(lineEnd),
		start: start === end ? blockEnd : lineStart,
		end: blockEnd,
	};
}
