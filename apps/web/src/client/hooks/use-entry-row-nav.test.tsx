import type { WorkEntry } from "@spantail/core";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { useEntryRowNav } from "./use-entry-row-nav";

// Mock the entry dialog so we control the panel selection (viewEntryId) and can
// observe openView/registerEntries. `state.viewEntryId` is read on every render.
const { openView, registerEntries, state } = vi.hoisted(() => ({
	openView: vi.fn(),
	registerEntries: vi.fn(),
	state: { viewEntryId: null as string | null },
}));
vi.mock("@/components/entry-dialog", () => ({
	useEntryDialog: () => ({
		openView,
		viewEntryId: state.viewEntryId,
		registerEntries,
	}),
}));

afterEach(() => {
	cleanup();
	openView.mockClear();
	registerEntries.mockClear();
	state.viewEntryId = null;
});

const entries = [
	{ id: "a" },
	{ id: "b" },
	{ id: "c" },
] as unknown as WorkEntry[];

function Harness() {
	const containerRef = useRef<HTMLUListElement>(null);
	const { activeIndex } = useEntryRowNav(entries, containerRef);
	return (
		<ul ref={containerRef} data-testid="list" data-active={activeIndex}>
			{entries.map((e, i) => (
				<li key={e.id} data-nav-index={i}>
					{e.id}
				</li>
			))}
		</ul>
	);
}

const active = (c: HTMLElement) =>
	c.querySelector("[data-testid=list]")?.getAttribute("data-active");

it("registers its entries with the panel", () => {
	render(<Harness />);
	expect(registerEntries).toHaveBeenCalledWith(entries);
});

it("opens the first entry on j while the panel is closed", () => {
	render(<Harness />);
	fireEvent.keyDown(window, { key: "j" });
	expect(openView).toHaveBeenCalledWith(entries[0]);
});

it("ignores the arrow keys while the panel isn't showing an entry of this list", () => {
	const { container } = render(<Harness />);
	fireEvent.keyDown(window, { key: "ArrowDown" });
	expect(active(container)).toBe("-1");
	expect(openView).not.toHaveBeenCalled();
});

it("follows the panel selection and moves it with j/k and the arrows", () => {
	state.viewEntryId = "b";
	const { container } = render(<Harness />);
	// The highlight is the panel's entry (index of "b").
	expect(active(container)).toBe("1");
	fireEvent.keyDown(window, { key: "ArrowDown" });
	expect(openView).toHaveBeenLastCalledWith(entries[2]);
	fireEvent.keyDown(window, { key: "k" });
	expect(openView).toHaveBeenLastCalledWith(entries[0]);
});

it("starts from the first row when the panel shows an entry not in this list", () => {
	state.viewEntryId = "zzz";
	const { container } = render(<Harness />);
	expect(active(container)).toBe("-1");
	// Arrows are gated off (they scroll the page); j opens this list's first row.
	fireEvent.keyDown(window, { key: "ArrowDown" });
	expect(openView).not.toHaveBeenCalled();
	fireEvent.keyDown(window, { key: "j" });
	expect(openView).toHaveBeenCalledWith(entries[0]);
});
