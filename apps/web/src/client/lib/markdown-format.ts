/** A formatting action offered by the markdown editor toolbar. */
export type MarkdownFormat = "bold" | "italic" | "code" | "link" | "list";

/** A textarea's text plus its selection (`start` ≤ `end`, string offsets). */
export interface TextSelection {
	value: string;
	start: number;
	end: number;
}

const WRAP_MARKERS = { bold: "**", italic: "_", code: "`" } as const;

/**
 * Applies a markdown formatting action to the selected text and returns the new
 * text and the selection to restore. Inline markers toggle: applying one to a
 * selection already wrapped in it removes the markers.
 */
export function applyMarkdownFormat(
	sel: TextSelection,
	format: MarkdownFormat,
): TextSelection {
	switch (format) {
		case "bold":
		case "italic":
			return toggleWrap(sel, WRAP_MARKERS[format]);
		case "code":
			return sel.value.slice(sel.start, sel.end).includes("\n")
				? fenceBlock(sel)
				: toggleWrap(sel, WRAP_MARKERS.code);
		case "link":
			return insertLink(sel);
		case "list":
			return toggleList(sel);
	}
}

function toggleWrap(
	{ value, start, end }: TextSelection,
	marker: string,
): TextSelection {
	const n = marker.length;
	if (
		value.slice(start - n, start) === marker &&
		value.slice(end, end + n) === marker
	) {
		return {
			value:
				value.slice(0, start - n) +
				value.slice(start, end) +
				value.slice(end + n),
			start: start - n,
			end: end - n,
		};
	}
	return {
		value: `${value.slice(0, start)}${marker}${value.slice(start, end)}${marker}${value.slice(end)}`,
		start: start + n,
		end: end + n,
	};
}

/** Wraps a multi-line selection in a fenced code block on lines of its own. */
function fenceBlock({ value, start, end }: TextSelection): TextSelection {
	const before = start === 0 || value[start - 1] === "\n" ? "" : "\n";
	const after = end === value.length || value[end] === "\n" ? "" : "\n";
	const open = `${before}\`\`\`\n`;
	const body = value.slice(start, end);
	// A selection of whole lines already ends in the closing fence's newline.
	const close = `${body.endsWith("\n") ? "" : "\n"}\`\`\``;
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
