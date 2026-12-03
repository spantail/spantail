import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it } from "vitest";

import { MarkdownEditor } from "./markdown-editor";

afterEach(cleanup);

function Harness({
	initial,
	maxLength,
}: {
	initial: string;
	maxLength?: number;
}) {
	const [value, setValue] = useState(initial);
	return (
		<MarkdownEditor value={value} onChange={setValue} maxLength={maxLength} />
	);
}

function renderEditor(initial: string, maxLength?: number) {
	render(<Harness initial={initial} maxLength={maxLength} />);
	return screen.getByRole("textbox") as HTMLTextAreaElement;
}

// No i18n instance is initialised in client tests, so labels are their keys.
const toolbarButton = (format: string) =>
	screen.getByRole("button", { name: `markdownEditor.toolbar.${format}` });

it("formats the selection from the toolbar and keeps it selected", () => {
	const box = renderEditor("say hi now");
	box.setSelectionRange(4, 6);
	fireEvent.click(toolbarButton("bold"));
	expect(box.value).toBe("say **hi** now");
	expect([box.selectionStart, box.selectionEnd]).toEqual([6, 8]);
});

it("applies bold and italic with Cmd/Ctrl+B and Cmd/Ctrl+I", () => {
	const box = renderEditor("hi");
	box.setSelectionRange(0, 2);
	fireEvent.keyDown(box, { key: "b", metaKey: true });
	expect(box.value).toBe("**hi**");
	fireEvent.keyDown(box, { key: "i", ctrlKey: true });
	expect(box.value).toBe("***hi***");
});

it("skips a format that would exceed maxLength", () => {
	const box = renderEditor("abcd", 5);
	box.setSelectionRange(0, 4);
	fireEvent.click(toolbarButton("bold"));
	expect(box.value).toBe("abcd");
});

it("hides the toolbar in preview", () => {
	renderEditor("**hi**");
	fireEvent.click(
		screen.getByRole("button", { name: "markdownEditor.preview" }),
	);
	expect(
		screen.queryByRole("button", { name: "markdownEditor.toolbar.bold" }),
	).toBeNull();
});
