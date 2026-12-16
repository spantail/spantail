import {
	formatDuration,
	headlineTokens,
	type ProjectGithubItem,
	shiftDays,
	todayInTimezone,
	type WorkEntry,
} from "@spantail/core";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { DetailPanel } from "@/components/detail-panel";
import {
	GithubKindIcon,
	GithubStateBadge,
	githubItemLabel,
} from "@/components/github-refs";
import { TokenSplit } from "@/components/home/token-split";
import { ExternalMark, githubItemUrl } from "@/components/project/github-item";
import { PROJECT_TITLE_HEIGHT } from "@/components/project/member-days";
import {
	type BlankCopy,
	ProjectBlank,
} from "@/components/project/project-blank";
import { UnknownMark } from "@/components/unknown-mark";
import { useListKeyboardNav } from "@/hooks/use-list-keyboard-nav";
import { useToday } from "@/hooks/use-today";
import { useUserTimezone } from "@/hooks/use-user-timezone";
import { api } from "@/lib/api";
import { formatCompactNumber, formatDay } from "@/lib/format";
import { tokensAcrossAgents } from "@/lib/tokens-across-agents";
import { cn } from "@/lib/utils";

// The table's headings pin under the title row and the tab row.
const HEADINGS_TOP = PROJECT_TITLE_HEIGHT + 44;
// The widest possible range, for "anything ever".
const EVER_FROM = "2000-01-01";

interface GithubListQuery {
	from: string;
	to: string;
	userId?: string;
}

/**
 * A project's issues and pull requests for a period and filter: the GitHub
 * tab's list, whose facts the other tabs' "#12" chips also read.
 */
export const projectGithubQuery = (
	projectId: string,
	q: GithubListQuery,
	timezone: string,
) => ({
	// Sessions fall on days in the viewer's timezone.
	queryKey: ["project-github", projectId, q, timezone],
	queryFn: () => api.listProjectGithubItems(projectId, q),
});

/**
 * The project page's GitHub tab: the issues and pull requests the period's
 * work entries and sessions point at, newest activity first. The period and
 * the filter only pick which are listed; each row's work time and tokens are
 * its whole total in the project. Rows open the issue's panel.
 */
export function GithubTab({
	projectId,
	from,
	to,
	userId,
	instanceAdmin,
	archived,
	filterLabel,
	inPeriod,
	onJump,
	onClearFilter,
	personOf,
	onEditEntry,
}: {
	projectId: string;
	from: string;
	to: string;
	userId?: string;
	/** May connect the GitHub App (an instance-level setting). */
	instanceAdmin: boolean;
	archived: boolean;
	/** The member the page is narrowed to, as named in sentences. */
	filterLabel: string;
	/** The period inside a sentence. */
	inPeriod: string;
	/** Shows the 30 days up to a date. */
	onJump: (date: string) => void;
	onClearFilter: () => void;
	personOf: (userId: string) => { name: string; imageUrl: string | null };
	onEditEntry?: (entry: WorkEntry) => void;
}) {
	const { t, i18n } = useTranslation();
	const navigate = useNavigate();
	const timezone = useUserTimezone();
	const today = useToday();
	const narrowed = userId !== undefined;
	const list = (q: GithubListQuery) =>
		projectGithubQuery(projectId, q, timezone);
	const items = useQuery(list({ from, to, userId }));
	const rows = items.data ?? [];
	const empty = items.isSuccess && rows.length === 0;
	// Why it is empty (asked only then): anything ever; the period for
	// everyone; the narrowed member ever; the nearest records around it.
	const far = todayInTimezone(timezone, new Date(Date.now() + 864e5 * 366));
	const ever = useQuery({
		...list({ from: EVER_FROM, to: far }),
		enabled: empty,
	});
	const periodAll = useQuery({
		...list({ from, to }),
		enabled: empty && narrowed,
	});
	const before = useQuery({
		...list({ from: EVER_FROM, to: shiftDays(from, -1), userId }),
		enabled: empty,
	});
	const after = useQuery({
		...list({ from: shiftDays(to, 1), to: far, userId }),
		enabled: empty,
	});
	const app = useQuery({
		queryKey: ["instance"],
		queryFn: () => api.getInstance(),
	});
	const newest = (data: ProjectGithubItem[] | undefined) =>
		(data ?? [])
			.map((x) => x.lastActivityDate)
			.sort()
			.at(-1);

	const blank = (): BlankCopy | null => {
		if (!ever.isSuccess || (narrowed && !periodAll.isSuccess)) return null;
		if (!before.isSuccess || !after.isSuccess) return null;
		const noun = t("projectPage.blank.githubNoun");
		if (ever.data.length === 0) {
			if (archived)
				return { title: t("projectPage.blank.archivedNever", { noun }) };
			return {
				title: t("projectPage.blank.githubNever"),
				text: t("projectPage.blank.githubNeverText"),
				items: app.data?.githubAppEnabled
					? undefined
					: [
							instanceAdmin
								? {
										text: t("projectPage.blank.connectApp"),
										action: {
											label: t("projectPage.blank.connectAppAction"),
											onClick: () => navigate({ to: "/settings/github-app" }),
										},
									}
								: {
										text: t("projectPage.blank.appMissing"),
										note: t("projectPage.blank.appMissingNote"),
									},
						],
			};
		}
		const clear = [
			{ label: t("projectPage.blank.clearFilter"), onClick: onClearFilter },
		];
		if (narrowed && (periodAll.data?.length ?? 0) > 0)
			return {
				title: t("projectPage.blank.member", {
					noun,
					member: filterLabel,
					period: inPeriod,
				}),
				actions: clear,
			};
		const earlier = newest(before.data);
		const later = newest(after.data);
		if (narrowed && !earlier && !later)
			return {
				title: t("projectPage.blank.memberNever", {
					noun,
					member: filterLabel,
				}),
				actions: clear,
			};
		const title = t("projectPage.blank.period", { noun, period: inPeriod });
		const target = earlier ?? later;
		if (!target) return { title };
		const date = formatDay(target, i18n.language, { now: today });
		return {
			title,
			text:
				t(earlier ? "projectPage.blank.lastOn" : "projectPage.blank.someOn", {
					date,
				}) + (archived && earlier ? t("projectPage.blank.archivedEnded") : ""),
			actions: [
				{
					label: t("projectPage.blank.jump", {
						date: formatDay(target, i18n.language, {
							now: today,
							weekday: "none",
						}),
					}),
					onClick: () => onJump(target),
				},
			],
		};
	};

	const [viewing, setViewing] = useState<string | null>(null);
	const index = rows.findIndex((x) => keyOf(x) === viewing);
	const open = index >= 0 ? rows[index] : undefined;
	const listRef = useRef<HTMLTableSectionElement>(null);
	useListKeyboardNav({
		length: rows.length,
		index,
		arrowKeys: index >= 0,
		onMove: (next) => {
			const row = rows[next];
			if (row) setViewing(keyOf(row));
		},
		containerRef: listRef,
	});

	if (items.isPending)
		return (
			<p className="text-muted-foreground p-4 text-center text-sm">
				{t("app.loading")}
			</p>
		);
	if (items.isError)
		return (
			<p className="text-muted-foreground p-4 text-center text-sm">
				{t("errors.generic")}
			</p>
		);
	if (empty) {
		const copy = blank();
		return copy ? <ProjectBlank {...copy} /> : null;
	}
	return (
		<>
			<GithubTable
				rows={rows}
				selected={viewing}
				onSelect={setViewing}
				listRef={listRef}
			/>
			{open && (
				<DetailPanel
					item={{
						kind: "github",
						source: { projectId },
						repo: open.repo,
						number: open.number,
						item: open.item,
					}}
					index={index}
					total={rows.length}
					onPrev={
						index > 0
							? () => setViewing(keyOf(rows[index - 1] as ProjectGithubItem))
							: undefined
					}
					onNext={
						index < rows.length - 1
							? () => setViewing(keyOf(rows[index + 1] as ProjectGithubItem))
							: undefined
					}
					onClose={() => setViewing(null)}
					personOf={personOf}
					onEditEntry={onEditEntry}
				/>
			)}
		</>
	);
}

const keyOf = (x: ProjectGithubItem) => `${x.repo}#${x.number}`;

/**
 * The issues and pull requests as a table: link out, state, last activity,
 * work time, and tokens. Given `onSelect`, a row opens on click. `repoLine`
 * (Home) writes the line under the title as `owner/repo #N`, like the panel.
 */
export function GithubTable({
	rows,
	selected = null,
	onSelect,
	listRef,
	repoLine = false,
}: {
	rows: ProjectGithubItem[];
	/** The open row's key (`repo#number`). */
	selected?: string | null;
	onSelect?: (key: string) => void;
	listRef?: React.Ref<HTMLTableSectionElement>;
	repoLine?: boolean;
}) {
	const { t } = useTranslation();
	return (
		<table className="w-full text-sm">
			<thead>
				<tr>
					<Heading>{t("projectPage.github.item")}</Heading>
					<Heading>{t("projectPage.github.stateLabel")}</Heading>
					<Heading>{t("projectPage.github.lastUpdated")}</Heading>
					<Heading right>{t("home.summary.workTime")}</Heading>
					<Heading right>{t("home.summary.tokens")}</Heading>
				</tr>
			</thead>
			<tbody ref={listRef}>
				{rows.map((row, i) => (
					<GithubRow
						key={keyOf(row)}
						row={row}
						index={i}
						selected={keyOf(row) === selected}
						onSelect={onSelect && (() => onSelect(keyOf(row)))}
						repoLine={repoLine}
					/>
				))}
			</tbody>
		</table>
	);
}

function Heading({
	children,
	right = false,
}: {
	children: React.ReactNode;
	right?: boolean;
}) {
	return (
		<th
			className={cn(
				"bg-background text-muted-foreground sticky z-10 px-3 py-2 text-xs font-medium whitespace-nowrap shadow-[inset_0_-1px_0_var(--border)]",
				right ? "text-right" : "text-left",
			)}
			style={{ top: HEADINGS_TOP }}
		>
			{children}
		</th>
	);
}

/** One issue or pull request: link out, state, last activity, totals. */
function GithubRow({
	row,
	index,
	selected,
	onSelect,
	repoLine,
}: {
	row: ProjectGithubItem;
	index: number;
	selected: boolean;
	onSelect?: () => void;
	repoLine: boolean;
}) {
	const { t, i18n } = useTranslation();
	const today = useToday();
	const ref = useRef<HTMLTableRowElement>(null);
	useEffect(() => {
		if (selected) ref.current?.scrollIntoView({ block: "nearest" });
	}, [selected]);
	const label = githubItemLabel(t, row.item, row.number);
	return (
		<tr
			ref={ref}
			data-nav-index={index}
			onClick={onSelect}
			aria-selected={selected || undefined}
			className={cn(
				"scroll-mt-40 border-b transition-colors last:border-0",
				onSelect && "cursor-pointer",
				selected ? "bg-muted" : onSelect && "hover:bg-muted/40",
			)}
		>
			<td className="px-3 py-2.5 align-middle">
				<span className="flex items-start gap-2.5">
					<GithubKindIcon item={row.item} className="mt-0.5" />
					<span className="min-w-0">
						<a
							href={githubItemUrl(row.repo, row.number)}
							target="_blank"
							rel="noopener noreferrer"
							onClick={(e) => e.stopPropagation()}
							className="decoration-foreground/30 underline-offset-4 hover:underline"
						>
							{row.item?.title ?? label}
							<ExternalMark />
						</a>
						<span className="text-muted-foreground mt-0.5 block text-xs tabular-nums">
							{repoLine
								? `${row.repo} #${row.number}`
								: `${label} · ${row.repo}`}
						</span>
					</span>
				</span>
			</td>
			<td className="px-3 py-2.5 align-middle whitespace-nowrap">
				{row.item ? (
					<GithubStateBadge state={row.item.state} />
				) : (
					<span className="text-muted-foreground text-xs">—</span>
				)}
			</td>
			<td className="text-muted-foreground px-3 py-2.5 align-middle whitespace-nowrap tabular-nums">
				{formatDay(row.lastActivityDate, i18n.language, { now: today })}
			</td>
			<td className="px-3 py-2.5 text-right align-middle whitespace-nowrap tabular-nums">
				{row.workMinutes === null ? (
					<span className="text-muted-foreground">—</span>
				) : (
					formatDuration(row.workMinutes)
				)}
			</td>
			<td className="px-3 py-2.5 text-right align-middle whitespace-nowrap">
				<RowTokens row={row} />
			</td>
		</tr>
	);
}

/**
 * A row's tokens: every member's agents together (input + output, with the
 * split), like its work time. Unknown usage is counted, never added as 0.
 */
function RowTokens({ row }: { row: ProjectGithubItem }) {
	const { t } = useTranslation();
	// The item's total: every member's agents together (a screen choice; the
	// API keeps tokens per agent).
	const tokens = tokensAcrossAgents(row.tokensByAgent);
	if (!tokens) {
		return (
			<span className="text-muted-foreground">
				{row.unknownSessions > 0 ? t("agentSessions.unknown") : "—"}
			</span>
		);
	}
	return (
		<span className="inline-flex items-baseline gap-2 tabular-nums">
			<span className="inline-flex items-center gap-1">
				{formatCompactNumber(headlineTokens(tokens))}
				{row.unknownSessions > 0 && <UnknownMark count={row.unknownSessions} />}
			</span>
			<TokenSplit totals={tokens} className="text-[11px]" />
		</span>
	);
}
