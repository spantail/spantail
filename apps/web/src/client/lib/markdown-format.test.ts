import { describe, expect, it } from "vitest";

import {
	applyMarkdownFormat,
	type MarkdownFormat,
	type TextSelection,
} from "./markdown-format";

/** Writes a selection as text with `[` `]` marking it (`|` for a caret). */
function show({ value, start, end }: TextSelection): string {
	return start === end
		? `${value.slice(0, start)}|${value.slice(start)}`
		: `${value.slice(0, start)}[${value.slice(start, end)}]${value.slice(end)}`;
}

/** Parses the notation `show` writes. */
function parse(text: string): TextSelection {
	const caret = text.indexOf("|");
	if (caret !== -1) {
		const value = text.slice(0, caret) + text.slice(caret + 1);
		return { value, start: caret, end: caret };
	}
	const open = text.indexOf("[");
	const close = text.indexOf("]");
	const value =
		text.slice(0, open) + text.slice(open + 1, close) + text.slice(close + 1);
	return { value, start: open, end: close - 1 };
}

const apply = (text: string, format: MarkdownFormat) =>
	show(applyMarkdownFormat(parse(text), format));

describe("applyMarkdownFormat", () => {
	it("wraps the selection in bold and italic markers", () => {
		expect(apply("say [hi] now", "bold")).toBe("say **[hi]** now");
		expect(apply("say [hi] now", "italic")).toBe("say *[hi]* now");
		// Asterisks emphasize inside a word, where underscores would not.
		expect(apply("h[ell]o", "italic")).toBe("h*[ell]*o");
	});

	it("inserts an empty marker pair around a caret", () => {
		expect(apply("a |b", "bold")).toBe("a **|**b");
	});

	it("removes markers already wrapping the selection", () => {
		expect(apply("say **[hi]** now", "bold")).toBe("say [hi] now");
		expect(apply("a **|**b", "bold")).toBe("a |b");
		expect(apply("*[hi]*", "italic")).toBe("[hi]");
	});

	it("keeps whitespace at the selection's edges outside the markers", () => {
		expect(apply("say[ hi ]now", "bold")).toBe("say **[hi]** now");
		expect(apply("say[ hi ]now", "code")).toBe("say `[hi]` now");
	});

	it("tells bold and italic apart by the surrounding asterisks", () => {
		expect(apply("**[hi]**", "italic")).toBe("***[hi]***");
		expect(apply("*[hi]*", "bold")).toBe("***[hi]***");
		expect(apply("***[hi]***", "italic")).toBe("**[hi]**");
		expect(apply("***[hi]***", "bold")).toBe("*[hi]*");
	});

	it("uses inline code for one line and a fence for several", () => {
		expect(apply("run [ls] now", "code")).toBe("run `[ls]` now");
		expect(apply("x\n[a\nb]\ny", "code")).toBe("x\n```\n[a\nb]\n```\ny");
		expect(apply("x [a\nb] y", "code")).toBe("x \n```\n[a\nb]\n```\n y");
		expect(apply("[a\nb\n]c", "code")).toBe("```\n[a\nb\n]```\nc");
		expect(apply("run `[ls]` now", "code")).toBe("run [ls] now");
	});

	it("picks code delimiters longer than any backtick run in the selection", () => {
		expect(apply("[a`b]", "code")).toBe("``[a`b]``");
		expect(apply("[`a]", "code")).toBe("`` [`a] ``");
		expect(apply("`` [`a] ``", "code")).toBe("[`a]");
		expect(apply("[```\nx\n```]", "code")).toBe("````\n[```\nx\n```]\n````");
	});

	it("links the selection and selects the url placeholder", () => {
		expect(apply("see [docs] here", "link")).toBe("see [docs]([url]) here");
		expect(apply("see | here", "link")).toBe("see [|](url) here");
	});

	it("prefixes each selected line with a bullet, and toggles it off", () => {
		expect(apply("[a\nb]\nc", "list")).toBe("[- a\n- b]\nc");
		expect(apply("[- a\n- b]\nc", "list")).toBe("[a\nb]\nc");
		expect(apply("x\nit|em\ny", "list")).toBe("x\n- item|\ny");
	});

	it("leaves the next line alone when the selection ends at a line break", () => {
		expect(apply("[a\n]b", "list")).toBe("[- a]\nb");
	});

	it("does not skip a first line that is empty", () => {
		expect(apply("|\nb", "list")).toBe("- |\nb");
	});
});
