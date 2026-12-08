import { useQueries } from "@tanstack/react-query";
import { useEffect, useState } from "react";

// Some log ten a day: a page holds a busy member's week or more.
const PAGE_SIZE = 100;
// Days past those shown that a load reaches for: a member with less than a
// week loaded ahead fetches their next page, so a page this size is in well
// before the reader gets there, and one with more makes no request.
const AHEAD = 7;

/**
 * A project tab's rows in member columns, each member paged on their own:
 * a busy member's next page never waits for, nor drags along, the others.
 * Only days every column has completely are shown, so a column never has a
 * gap; the counts (the server's, per member and per member-day) tell when a
 * day is complete without loading past it.
 */
export function useMemberPages<Row>({
	queryKey,
	members,
	days,
	countOf,
	dayOf,
	fetchPage,
	enabled = true,
}: {
	/** The tab's rows (filter, period); the member and page are added. */
	queryKey: readonly unknown[];
	/** The columns' members. */
	members: string[];
	/** The days with rows in any column, newest first. */
	days: string[];
	/** A member's rows in the period, or on one day. */
	countOf: (userId: string, day?: string) => number;
	dayOf: (row: Row) => string;
	/** A member's rows, newest first. */
	fetchPage: (userId: string, offset: number, limit: number) => Promise<Row[]>;
	enabled?: boolean;
}) {
	const scope = JSON.stringify(queryKey);
	const [wanted, setWanted] = useState<{
		scope: string;
		pages: Record<string, number>;
	}>({ scope, pages: {} });
	const pages = wanted.scope === scope ? wanted.pages : {};
	const plan = members.flatMap((userId) =>
		Array.from({ length: pages[userId] ?? 1 }, (_, page) => ({
			userId,
			page,
		})),
	);
	const results = useQueries({
		queries: plan.map(({ userId, page }) => ({
			queryKey: [...queryKey, userId, page],
			queryFn: () => fetchPage(userId, page * PAGE_SIZE, PAGE_SIZE),
			enabled,
		})),
	});

	// Each member's rows: their pages in order, up to the first not loaded.
	const loaded = new Map<
		string,
		{ rows: Row[]; done: boolean; fetching: boolean; broken: boolean }
	>();
	plan.forEach(({ userId }, i) => {
		const result = results[i];
		const member = loaded.get(userId) ?? {
			rows: [],
			done: false,
			fetching: false,
			broken: false,
		};
		loaded.set(userId, member);
		if (result?.isPending) member.fetching = true;
		if (member.broken || !result?.data) {
			member.broken = true;
			return;
		}
		member.rows.push(...result.data);
		if (result.data.length < PAGE_SIZE) member.done = true;
	});
	for (const [userId, member] of loaded) {
		if (member.rows.length >= countOf(userId)) member.done = true;
	}

	/** Whether a member's column has all of a day. */
	const complete = (userId: string, day: string) => {
		const member = loaded.get(userId);
		if (!member) return false;
		if (member.done) return true;
		const oldest = member.rows.at(-1);
		if (!oldest) return false;
		const last = dayOf(oldest);
		if (day !== last) return day > last;
		const onDay = member.rows.filter((row) => dayOf(row) === day).length;
		return onDay >= countOf(userId, day);
	};
	const shownCount = days.findIndex(
		(day) => !members.every((userId) => complete(userId, day)),
	);
	const shown = shownCount < 0 ? days : days.slice(0, shownCount);
	const shownSet = new Set(shown);

	const fetching = [...loaded.values()].some((m) => m.fetching);
	/** Loads the next pages of the members short of the days just ahead. */
	const loadMore = () => {
		if (shown.length === days.length) return;
		const target = days[Math.min(days.length, shown.length + AHEAD) - 1];
		if (!target) return;
		const next = { ...pages };
		let changed = false;
		for (const userId of members) {
			const member = loaded.get(userId);
			if (!member || member.done || member.fetching || member.broken) continue;
			if (complete(userId, target)) continue;
			next[userId] = (pages[userId] ?? 1) + 1;
			changed = true;
		}
		if (changed) setWanted({ scope, pages: next });
	};

	// Loads while the reader is near the end, page after page: one page may
	// complete no new day (a member with more than a page on one). Until the
	// first day is complete there is no end to be near, so it loads then too.
	const [near, setNear] = useState(false);
	const error = results.some((r) => r.isError);
	const wanting = enabled && (near || (shown.length === 0 && days.length > 0));
	// biome-ignore lint/correctness/useExhaustiveDependencies: load again each time a page lands
	useEffect(() => {
		if (wanting && !fetching && !error) loadMore();
	}, [wanting, fetching, error, results.length]);

	return {
		/** A member's rows on the shown days. */
		rowsOf: (userId: string) =>
			(loaded.get(userId)?.rows ?? []).filter((row) =>
				shownSet.has(dayOf(row)),
			),
		shownDays: shown,
		more: shown.length < days.length,
		fetching,
		/** Tells whether the reader is near the last day shown. */
		setNear,
		error,
		retry: () => {
			for (const result of results) if (result.isError) result.refetch();
		},
	};
}
