import {
	type GithubIssueRef,
	parseGithubRef,
	repoUrlFromFullName,
	type WorkEntryGithubRef,
} from "@spantail/core";
import { ChevronRightIcon, GitPullRequestIcon } from "lucide-react";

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

/** A full-width row naming the repository and number. */
export function GithubRefCard({
	issue,
	className,
}: {
	issue: GithubIssueRef;
	className?: string;
}) {
	return (
		<a
			href={githubRefUrl(issue)}
			target="_blank"
			rel="noopener noreferrer"
			className={cn(
				"group bg-background hover:border-foreground/25 hover:bg-muted/50 flex items-center gap-2.5 rounded-lg border px-3 py-2 text-sm transition-colors",
				className,
			)}
		>
			<GitPullRequestIcon className="text-muted-foreground size-3.5 shrink-0" />
			<span className="min-w-0 flex-1 truncate font-mono text-[13px]">
				<span className="text-muted-foreground">{issue.fullName}</span>
				<span className="text-foreground">#{issue.number}</span>
			</span>
			<ChevronRightIcon className="text-muted-foreground/50 group-hover:text-muted-foreground size-3.5 shrink-0 transition-transform group-hover:translate-x-0.5" />
		</a>
	);
}
