import { type QueryKey, useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";

const PAGE_SIZE = 50;

/**
 * Walks a paged list around one item, for a detail view's prev/next: pages load
 * until the list holds the item and the one after it, so a deep link past the
 * first page still finds its place and "next" is known at a page's end.
 * Nothing loads while `id` is undefined.
 */
export function usePagedWalk<T extends { id: string }>({
	queryKey,
	fetchPage,
	id,
}: {
	queryKey: QueryKey;
	fetchPage: (page: { limit: number; offset: number }) => Promise<T[]>;
	id: string | undefined;
}) {
	const query = useInfiniteQuery({
		queryKey,
		queryFn: ({ pageParam }) =>
			fetchPage({ limit: PAGE_SIZE, offset: pageParam }),
		initialPageParam: 0,
		getNextPageParam: (lastPage, allPages) =>
			lastPage.length < PAGE_SIZE ? undefined : allPages.length * PAGE_SIZE,
		enabled: id !== undefined,
	});
	const items = useMemo(() => query.data?.pages.flat() ?? [], [query.data]);
	const index = items.findIndex((item) => item.id === id);
	// A failed page stops the walk instead of retrying it in a loop; the query's
	// next refetch (window focus, a change to the list) clears the error.
	const needsMore =
		id !== undefined &&
		query.hasNextPage &&
		!query.isFetchingNextPage &&
		!query.isFetchNextPageError &&
		(index === -1 || index === items.length - 1);
	const { fetchNextPage } = query;
	useEffect(() => {
		if (needsMore) fetchNextPage();
	}, [needsMore, fetchNextPage]);

	return {
		items,
		index,
		prev: index > 0 ? items[index - 1] : undefined,
		next: index >= 0 ? items[index + 1] : undefined,
		// Whether `next` is settled: loaded, or the item is the list's last. At a
		// loaded page's edge it is not, until the next page arrives.
		nextKnown: index >= 0 && (index < items.length - 1 || !query.hasNextPage),
	};
}
