import type { WorkEntrySummary } from "@spantail/core";

type Key = WorkEntrySummary["groups"][number]["key"];
type Figures = { minutes: number; entryCount: number };

/**
 * Re-groups a summary by a subset of its keys, summing minutes and entry
 * counts. Only for summaries not grouped by tag, whose groups overlap.
 */
function rollUp<K extends keyof Key>(
	groups: WorkEntrySummary["groups"],
	keys: K[],
): Array<Required<Pick<Key, K>> & Figures> {
	const out = new Map<string, Required<Pick<Key, K>> & Figures>();
	for (const group of groups) {
		const id = JSON.stringify(keys.map((k) => group.key[k]));
		let row = out.get(id);
		if (!row) {
			row = {
				...(Object.fromEntries(keys.map((k) => [k, group.key[k]])) as Required<
					Pick<Key, K>
				>),
				minutes: 0,
				entryCount: 0,
			};
			out.set(id, row);
		}
		row.minutes += group.minutes;
		row.entryCount += group.entryCount;
	}
	return [...out.values()];
}

const byMinutes = (a: Figures, b: Figures) => b.minutes - a.minutes;

/**
 * The views the screens draw from one summary grouped by `date` plus
 * `project` or `user`: the total, each date (ascending), each project and
 * user (most minutes first), and each user's dates. A view whose key the
 * summary was not grouped by is meaningless.
 */
export function workViews(summary: WorkEntrySummary) {
	const { groups } = summary;
	return {
		totalMinutes: groups.reduce((sum, g) => sum + g.minutes, 0),
		entryCount: groups.reduce((sum, g) => sum + g.entryCount, 0),
		byDate: rollUp(groups, ["date"]).sort((a, b) =>
			a.date.localeCompare(b.date),
		),
		byProject: rollUp(groups, ["projectId"]).sort(byMinutes),
		byUser: rollUp(groups, ["userId"]).sort(byMinutes),
		byUserDate: rollUp(groups, ["userId", "date"]).sort(
			(a, b) =>
				a.date.localeCompare(b.date) || a.userId.localeCompare(b.userId),
		),
	};
}
export type WorkViews = ReturnType<typeof workViews>;
