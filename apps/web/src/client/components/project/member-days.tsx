import { type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { PersonAvatar } from "@/components/person-avatar";
import { useToday } from "@/hooks/use-today";
import { formatDay } from "@/lib/format";

/** One member's column: who, and their rows newest first. */
export interface MemberColumn<Row> {
	userId: string;
	name: string;
	imageUrl: string | null;
	rows: Row[];
}

const GAP = 24;
// A heading's avatar and name (about 133px for "Alice Nakamura"), the gap,
// and a large total with its marks ("12.3M ?" and "↓10.1M ↑2.2M", about
// 167px) take about 312px, and a day band's amount (161px) beside the pinned
// date (115px) about 284px: 330 fits both on one line and fits three columns
// on the widest page (about 1088px).
const MIN_COL = 330;
// Room for the rows' hover fill, which bleeds 0.5rem past a column.
const PAD = 8;
// The project page's pinned title row and tab row above the columns.
export const PROJECT_TITLE_HEIGHT = 72;
const TABS_HEIGHT = 44;
const HEADINGS_HEIGHT = 44;
/** Where column headings pin: right below the page's title row and tab row. */
export const COLUMN_HEADINGS_TOP = PROJECT_TITLE_HEIGHT + TABS_HEIGHT;

/**
 * Columns side by side, as the project page lays out its members: columns
 * that fit share the width; when they do not, each keeps MIN_COL and they
 * slide sideways (trackpad, a sideways wheel, a sideways swipe, or the focus
 * moving into one). The content moves rather than a scroll box, so pinned
 * rows above keep working. Spread `handlers` on a `relative overflow-x-clip
 * [contain:inline-size]` box (sized by the page, never by the columns) and
 * give each grid of columns `grid` and `gap-x-6`; a column's element carries
 * `data-column={i}`. Show `<SlideFade />` while `faded`. The column of the
 * selected row (`selected`, by its key) is kept in view as the selection moves,
 * so the keyboard's ↑/↓ and j/k walk the columns in turn.
 */
export function useSlidingColumns(
	n: number,
	selected: { key: string | null; column: number },
) {
	const ref = useRef<HTMLDivElement>(null);
	const [inner, setInner] = useState(0);
	const [freeX, setFreeX] = useState(0);
	useEffect(() => {
		const el = ref.current;
		if (!el) return;
		const measure = () => setInner(el.clientWidth - 2 * PAD);
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(el);
		return () => observer.disconnect();
	}, []);

	// Columns that fit share the width; ones that do not keep MIN_COL and
	// slide, the next one showing at the edge as far as it reaches.
	const sliding = n * MIN_COL + (n - 1) * GAP > inner;
	const colW =
		inner > 0 ? (sliding ? MIN_COL : (inner - GAP * (n - 1)) / n) : 0;
	const step = colW + GAP;
	const maxX = Math.max(0, n * step - GAP - inner);
	const x = Math.min(freeX, maxX);

	// Brings column `i` into view.
	const reveal = (i: number) => {
		if (i * step < x) setFreeX(i * step);
		else if (i * step + colW > x + inner)
			setFreeX(Math.min(maxX, i * step + colW - inner));
	};
	// And the column of whatever takes the focus (Tab), which clipping hides
	// from the browser's own scrolling.
	const onFocus = (e: React.FocusEvent) => {
		const column = (e.target as HTMLElement)
			.closest("[data-column]")
			?.getAttribute("data-column");
		if (column != null) reveal(Number(column));
	};
	// biome-ignore lint/correctness/useExhaustiveDependencies: follow the selection only
	useEffect(() => {
		if (selected.column >= 0) reveal(selected.column);
	}, [selected.key]);

	const slideTo = (next: number) => setFreeX(Math.max(0, Math.min(maxX, next)));
	const onWheel = (e: React.WheelEvent) => {
		if (!sliding || Math.abs(e.deltaX) < Math.abs(e.deltaY)) return;
		slideTo(x + e.deltaX);
	};
	// A sideways swipe on a touch screen slides the columns the same way; an
	// upright one keeps scrolling the page.
	const touch = useRef<{ x: number; y: number; from: number } | null>(null);
	const onTouchStart = (e: React.TouchEvent) => {
		const point = e.touches[0];
		touch.current =
			sliding && point ? { x: point.clientX, y: point.clientY, from: x } : null;
	};
	const onTouchMove = (e: React.TouchEvent) => {
		const point = e.touches[0];
		const start = touch.current;
		if (!start || !point) return;
		const dx = point.clientX - start.x;
		if (Math.abs(dx) < Math.abs(point.clientY - start.y)) return;
		slideTo(start.from - dx);
	};
	const grid = {
		gridTemplateColumns: colW
			? `repeat(${n}, ${colW}px)`
			: `repeat(${n}, minmax(0, 1fr))`,
		transform: `translateX(${-x}px)`,
		width: colW ? n * colW + (n - 1) * GAP : undefined,
	};
	return {
		handlers: { ref, onWheel, onTouchStart, onTouchMove, onFocus },
		grid,
		// More columns lie to the right.
		faded: sliding && x < maxX - 1,
	};
}

/** Fades the right edge over columns that slide on past it. */
export function SlideFade() {
	return (
		<div
			aria-hidden
			className="from-background pointer-events-none absolute top-0 right-0 bottom-0 z-20 w-6 bg-gradient-to-l to-transparent"
		/>
	);
}

/**
 * The project page's tabs of work entries and agent activity: one column per
 * member (at least 330px wide). Days run across every column: a band with the
 * date and each member's amount that day, over the members' rows that day.
 * The member headings pin under the tab row and the band of the day in view
 * under them. Columns that fit share the width; when they do not, each
 * keeps 330px and they slide sideways (trackpad or a sideways wheel); the
 * content moves rather than a scroll box, so the pinned rows keep
 * working. The days and amounts come from outside (the server's totals), so
 * the rows shown so far never decide them; nearing the last day shown asks
 * for more.
 */
export function MemberDays<Row>({
	columns,
	days,
	dayOf,
	keyOf,
	total,
	item,
	selectedKey,
	empty,
	more,
	onNearEnd,
}: {
	columns: MemberColumn<Row>[];
	/** The days to show, newest first. */
	days: string[];
	dayOf: (row: Row) => string;
	keyOf: (row: Row) => string;
	/**
	 * A member's amount: in the period for their heading, or on a day for a
	 * band; null when they have nothing that day.
	 */
	total: (userId: string, day?: string) => ReactNode | null;
	item: (row: Row) => ReactNode;
	selectedKey: string | null;
	/** The note in a member's column on a day they have nothing. */
	empty: string;
	/** Days remain past those shown: a note under the last one. */
	more: ReactNode | null;
	/** Whether the reader is near the last day shown, as it changes. */
	onNearEnd: (near: boolean) => void;
}) {
	const { i18n } = useTranslation();
	const today = useToday();
	const slide = useSlidingColumns(columns.length, {
		key: selectedKey,
		column: columns.findIndex((c) =>
			c.rows.some((row) => keyOf(row) === selectedKey),
		),
	});
	// Only the columns slide; the day bands' dates stay put at the left.
	const grid = slide.grid;
	// Says whether the end is within two screens below the view; whoever
	// loads keeps going while it is, however many pages that takes.
	const end = useRef<HTMLDivElement>(null);
	const nearEnd = useRef(onNearEnd);
	nearEnd.current = onNearEnd;
	const hasMore = more !== null;
	useEffect(() => {
		const el = end.current;
		if (!el || !hasMore) return;
		const observer = new IntersectionObserver(
			(records) => {
				const last = records.at(-1);
				if (last) nearEnd.current(last.isIntersecting);
			},
			{ rootMargin: "0px 0px 200% 0px" },
		);
		observer.observe(el);
		return () => {
			observer.disconnect();
			nearEnd.current(false);
		};
	}, [hasMore]);

	return (
		<div
			{...slide.handlers}
			// Sized by the page, never by the columns inside: `contain` keeps their
			// width out of the layout (a scroll box would unpin the headings).
			className="relative -mx-2 overflow-x-clip px-2 pb-2 [contain:inline-size]"
		>
			<div
				className="bg-background sticky z-10 -mx-2 h-11 px-2"
				style={{ top: COLUMN_HEADINGS_TOP }}
			>
				<div
					className="grid h-full items-end gap-x-6 transition-transform duration-100"
					style={grid}
				>
					{columns.map((column) => (
						<div
							key={column.userId}
							className="flex min-w-0 items-center justify-between gap-3 border-b pb-2"
						>
							<span className="inline-flex min-w-0 items-center gap-2 text-sm font-semibold">
								<PersonAvatar
									name={column.name}
									imageUrl={column.imageUrl}
									size={20}
								/>
								<span className="truncate">{column.name}</span>
							</span>
							{total(column.userId)}
						</div>
					))}
				</div>
			</div>
			{days.map((day) => {
				const byColumn = columns.map((c) =>
					c.rows.filter((row) => dayOf(row) === day),
				);
				return (
					<div key={day} className="pt-4">
						<div
							className="bg-background sticky z-[5] -mx-2 px-2 pt-1 pb-1"
							style={{ top: COLUMN_HEADINGS_TOP + HEADINGS_HEIGHT }}
						>
							{/* A warm tint, so a band never reads as a selected row. */}
							<div className="relative overflow-x-clip border-b bg-[oklch(0.975_0.012_85)] py-1.5 dark:bg-[oklch(0.25_0.012_85)]">
								{/* Fades out on its right, over a column's amount sliding under it. */}
								<h4 className="absolute inset-y-0 left-0 z-[1] flex items-center bg-[linear-gradient(to_right,oklch(0.975_0.012_85)_calc(100%-1.5rem),transparent)] pr-8 pl-2 text-sm font-semibold whitespace-nowrap dark:bg-[linear-gradient(to_right,oklch(0.25_0.012_85)_calc(100%-1.5rem),transparent)]">
									{formatDay(day, i18n.language, { now: today })}
								</h4>
								<div
									className="grid gap-x-6 transition-transform duration-100"
									style={grid}
								>
									{columns.map((column) => (
										<div key={column.userId} className="flex justify-end pr-2">
											{total(column.userId, day) ?? (
												<span className="text-muted-foreground text-sm">—</span>
											)}
										</div>
									))}
								</div>
							</div>
						</div>
						<div
							className="grid gap-x-6 transition-transform duration-100"
							style={grid}
						>
							{byColumn.map((rows, i) => (
								<ul
									key={columns[i]?.userId}
									data-column={i}
									className="flex min-w-0 flex-col gap-1 pt-1"
									aria-label={columns[i]?.name}
								>
									{rows.length ? (
										rows.map((row) => <li key={keyOf(row)}>{item(row)}</li>)
									) : (
										<li className="text-muted-foreground py-2 text-xs">
											{empty}
										</li>
									)}
								</ul>
							))}
						</div>
					</div>
				);
			})}
			{hasMore && (
				<div
					ref={end}
					className="text-muted-foreground p-4 text-center text-sm"
				>
					{more}
				</div>
			)}
			{slide.faded && <SlideFade />}
		</div>
	);
}
