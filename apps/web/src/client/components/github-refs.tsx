import {
	formatDuration,
	type GithubIssueRef,
	type GithubItemFacts,
	type GithubRefItem,
	parseGithubRef,
	repoUrlFromFullName,
	type WorkEntryGithubRef,
	type WorkEntryGithubRefTotal,
} from "@spantail/core";
import { ClockIcon, ExternalLinkIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { GitHubIcon } from "@/components/provider-icons";
import { cn } from "@/lib/utils";

/**
 * Distinct GitHub issues and pull requests, deduped case-insensitively, in
 * first-seen order. Raw session refs are parsed strictly — an unparsed ref is
 * dropped, so it never becomes an href.
 */
export function distinctGithubRefs(
	refs: Iterable<GithubIssueRef | string>,
): GithubIssueRef[] {
	const seen = new Set<string>();
	const out: GithubIssueRef[] = [];
	for (const ref of refs) {
		const parsed = typeof ref === "string" ? parseGithubRef(ref) : ref;
		if (!parsed) continue;
		const key = `${parsed.fullName.toLowerCase()}#${parsed.number}`;
		if (seen.has(key)) continue;
		seen.add(key);
		out.push(parsed);
	}
	return out;
}

/** The GitHub issues and pull requests a work entry carries. */
export function entryGithubRefs(entry: {
	githubRefs: WorkEntryGithubRef[];
}): GithubIssueRef[] {
	return entry.githubRefs.map((ref) => ({
		fullName: ref.repo,
		number: ref.number,
	}));
}

/** An issue or pull request's page (GitHub redirects `/issues/N` for a PR). */
function githubRefUrl(ref: GithubIssueRef): string {
	return `${repoUrlFromFullName(ref.fullName)}/issues/${ref.number}`;
}

/**
 * A compact "#N" chip naming the issue or pull request. It labels rows that
 * are themselves buttons, so it is not a link; the detail panels link it.
 */
export function GithubRefChip({
	issue,
	item = null,
}: {
	issue: GithubIssueRef;
	/** GitHub's facts, when known: the issue / PR icon in its state's colour. */
	item?: GithubItemFacts | null;
}) {
	return (
		<span
			title={`${issue.fullName}#${issue.number}${item ? ` ${item.title}` : ""}`}
			className="text-muted-foreground inline-flex items-center gap-1 rounded-md border px-1.5 py-px font-mono text-[11px] tabular-nums"
		>
			{item ? (
				<GithubKindIcon item={item} className="size-3" />
			) : (
				<GitHubIcon className="size-3" decorative />
			)}
			<span className="sr-only">{issue.fullName}</span>#{issue.number}
		</span>
	);
}

/**
 * The panels' GitHub section, as in the design. With GitHub's facts (`items`,
 * or a total that carries them): the whole row links out — title, "PR #12 ·
 * repo", the work logged on it, and its state. Without them (no App, or a
 * repository not mapped to the workspace): the "#12" chip, linked, beside the
 * work logged.
 */
export function GithubRefList({
	refs,
	totals,
	items = [],
}: {
	refs: GithubIssueRef[];
	/** The work logged on each ref in the workspace; null while unknown. */
	totals: WorkEntryGithubRefTotal[] | null;
	/** GitHub's facts on refs no total covers (a session's own refs). */
	items?: GithubRefItem[];
}) {
	const { t } = useTranslation();
	const same = (a: { repo: string; number: number }, ref: GithubIssueRef) =>
		a.repo.toLowerCase() === ref.fullName.toLowerCase() &&
		a.number === ref.number;
	return (
		<ul className="-mx-2 flex flex-col">
			{refs.map((ref) => {
				const total = totals?.find((item) => same(item, ref));
				const item =
					total?.item ?? items.find((x) => same(x, ref))?.item ?? null;
				const logged = total && total.entryCount > 0 && (
					// The total over the issue: its label covers the time and the count.
					<span className="text-muted-foreground inline-flex items-center gap-1 text-xs tabular-nums">
						<span className="mr-1">{t("entries.links.githubTotalLabel")}</span>
						<ClockIcon className="size-3" />
						{t("entries.links.githubTotal", {
							duration: formatDuration(total.totalMinutes),
							count: total.entryCount,
						})}
					</span>
				);
				const key = `${ref.fullName}#${ref.number}`;
				if (!item)
					return (
						<li key={key} className="flex items-center gap-2.5 px-2 py-1.5">
							<a
								href={githubRefUrl(ref)}
								target="_blank"
								rel="noopener noreferrer"
								className="group/gh inline-flex items-center gap-1"
							>
								<GithubRefChip issue={ref} />
								<ExternalLinkIcon className="text-muted-foreground group-hover/gh:text-foreground size-3" />
							</a>
							{logged}
						</li>
					);
				return (
					<li key={key}>
						<a
							href={githubRefUrl(ref)}
							target="_blank"
							rel="noopener noreferrer"
							className="group/gh hover:bg-muted/60 flex items-start gap-2.5 rounded-lg px-2 py-2 transition-colors"
						>
							<GithubKindIcon item={item} className="mt-0.5" />
							<span className="min-w-0 flex-1">
								<span className="decoration-foreground/30 block text-sm leading-snug underline-offset-4 group-hover/gh:underline">
									{item.title}
									<ExternalLinkIcon className="text-muted-foreground ml-1 inline-block size-3 -translate-y-px" />
								</span>
								<span className="text-muted-foreground mt-0.5 block text-xs tabular-nums">
									{githubItemLabel(t, item, ref.number)} · {ref.fullName}
								</span>
								{logged && <span className="mt-1 block">{logged}</span>}
							</span>
							<span className="mt-0.5 shrink-0">
								<GithubStateBadge state={item.state} />
							</span>
						</a>
					</li>
				);
			})}
		</ul>
	);
}

/** "PR #12" or "Issue #12" when GitHub said which; "#12" until then. */
export function githubItemLabel(
	t: (key: string) => string,
	item: GithubItemFacts | null,
	number: number,
): string {
	if (!item) return `#${number}`;
	return `${t(item.kind === "pull_request" ? "projectPage.github.pr" : "projectPage.github.issue")} #${number}`;
}

const githubStateColor: Record<GithubItemFacts["state"], string> = {
	open: "oklch(0.6 0.15 150)",
	merged: "oklch(0.6 0.17 300)",
	closed: "oklch(0.58 0.02 260)",
};

/** An issue's or pull request's state, as a coloured pill. */
export function GithubStateBadge({
	state,
}: {
	state: GithubItemFacts["state"];
}) {
	const { t } = useTranslation();
	const color = githubStateColor[state];
	return (
		<span
			className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap"
			style={{
				color,
				background: `color-mix(in oklch, ${color} 14%, transparent)`,
			}}
		>
			<span className="size-1.5 rounded-full" style={{ background: color }} />
			{t(`projectPage.github.state.${state}`)}
		</span>
	);
}

/**
 * Issue or pull request at a glance, as on GitHub: a ring with a dot (issue)
 * or the branch-and-arrow mark (pull request), in its state's colour. Until
 * GitHub has said (no App), neither kind nor state is known: the GitHub
 * mark, muted.
 */
export function GithubKindIcon({
	item,
	className,
}: {
	item: GithubItemFacts | null;
	className?: string;
}) {
	const { t } = useTranslation();
	if (!item)
		return (
			<GitHubIcon
				className={cn("text-muted-foreground size-4 shrink-0", className)}
			/>
		);
	const pr = item.kind === "pull_request";
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2"
			strokeLinecap="round"
			strokeLinejoin="round"
			className={cn("size-4 shrink-0", className)}
			style={{ color: githubStateColor[item.state] }}
			role="img"
			aria-label={t(pr ? "projectPage.github.pr" : "projectPage.github.issue")}
		>
			{pr ? (
				<>
					<circle cx="6" cy="6" r="2.5" />
					<circle cx="6" cy="18" r="2.5" />
					<circle cx="18" cy="18" r="2.5" />
					<path d="M6 8.5v7" />
					<path d="M18 15.5V9a3 3 0 0 0-3-3h-3.5" />
					<path d="M14 3.5 11.5 6 14 8.5" />
				</>
			) : (
				<>
					<circle cx="12" cy="12" r="9" />
					<circle cx="12" cy="12" r="1.6" fill="currentColor" />
				</>
			)}
		</svg>
	);
}
