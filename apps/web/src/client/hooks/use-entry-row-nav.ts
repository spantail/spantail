import type { WorkEntry } from "@spantail/core";
import { type RefObject, useEffect } from "react";

import { useEntryDialog } from "@/components/entry-dialog";
import { useListKeyboardNav } from "@/hooks/use-list-keyboard-nav";

/**
 * Wires an entry list (home timeline / project table) to the docked detail
 * panel: registers the list's ordered entries so the panel can move through
 * them, and selects with the keyboard the same way the session and GitHub
 * lists do. The row highlight is the panel's entry; `j`/`k` open the next or
 * previous entry in the panel (from the first row when none is open), and while
 * the panel shows an entry of this list the arrow keys move it too.
 *
 * Only one entry list is mounted at a time (home and project are separate
 * routes), so registration never has to arbitrate between lists.
 */
export function useEntryRowNav<E extends HTMLElement>(
	entries: WorkEntry[],
	containerRef: RefObject<E | null>,
	onLoadMore?: () => void,
): { activeIndex: number } {
	const { openView, viewEntryId, registerEntries } = useEntryDialog();
	// -1 when the panel is closed or shows an entry opened from elsewhere (e.g.
	// the search palette) that isn't a row here; the arrows then keep scrolling
	// the page.
	const activeIndex = viewEntryId
		? entries.findIndex((e) => e.id === viewEntryId)
		: -1;

	// Keep the panel's navigation list tracking what this list currently shows
	// (order, pagination). Register on change; clear only on unmount so a
	// re-render never briefly blanks the list under an open panel.
	useEffect(() => {
		registerEntries(entries);
	}, [entries, registerEntries]);
	useEffect(() => () => registerEntries(null), [registerEntries]);

	useListKeyboardNav({
		length: entries.length,
		index: activeIndex,
		arrowKeys: activeIndex >= 0,
		onMove: (next) => {
			const entry = entries[next];
			if (entry) openView(entry);
		},
		onReachEnd: onLoadMore,
		containerRef,
	});

	return { activeIndex };
}
