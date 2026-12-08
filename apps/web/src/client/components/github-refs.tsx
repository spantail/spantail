import {
	formatDuration,
	type GithubIssueRef,
	parseGithubRef,
	repoUrlFromFullName,
	type WorkEntryGithubRef,
	type WorkEntryGithubRefTotal,
} from "@spantail/core";
import { ClockIcon, ExternalLinkIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { GitHubIcon } from "@/components/provider-icons";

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
export function GithubRefChip({ issue }: { issue: GithubIssueRef }) {
	return (
		<span
			title={`${issue.fullName}#${issue.number}`}
			className="text-muted-foreground inline-flex items-center gap-1 rounded-md border px-1.5 py-px font-mono text-[11px] tabular-nums"
		>
			<GitHubIcon className="size-3" decorative />
			<span className="sr-only">{issue.fullName}</span>#{issue.number}
		</span>
	);
}

/**
 * The panels' GitHub section: each issue or pull request links to GitHub,
 * names its repository, and, once `totals` has it, the work logged on it.
 * Titles and states come with the GitHub connection (#316); until then an
 * item is named by its number.
 */
export function GithubRefList({
	refs,
	totals,
}: {
	refs: GithubIssueRef[];
	/** The work logged on each ref in the workspace; null while unknown. */
	totals: WorkEntryGithubRefTotal[] | null;
}) {
	const { t } = useTranslation();
	return (
		<ul className="flex flex-col gap-3">
			{refs.map((ref) => {
				const total = totals?.find(
					(item) =>
						item.repo.toLowerCase() === ref.fullName.toLowerCase() &&
						item.number === ref.number,
				);
				return (
					<li
						key={`${ref.fullName}#${ref.number}`}
						className="flex items-start gap-2.5"
					>
						<GitHubIcon className="text-muted-foreground mt-0.5 size-4 shrink-0" />
						<div className="flex min-w-0 flex-col gap-0.5">
							<a
								href={githubRefUrl(ref)}
								target="_blank"
								rel="noopener noreferrer"
								className="inline-flex items-center gap-1 text-sm font-medium hover:underline"
							>
								#{ref.number}
								<ExternalLinkIcon className="text-muted-foreground size-3" />
							</a>
							<span className="text-muted-foreground truncate text-xs">
								{ref.fullName}
							</span>
							{total && (
								<span className="text-muted-foreground flex items-center gap-1 text-xs tabular-nums">
									<ClockIcon className="size-3" />
									{t("entries.links.githubTotal", {
										duration: formatDuration(total.totalMinutes),
										count: total.entryCount,
									})}
								</span>
							)}
						</div>
					</li>
				);
			})}
		</ul>
	);
}
