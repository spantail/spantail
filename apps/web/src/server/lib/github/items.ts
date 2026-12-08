import {
	type Database,
	type GithubItemRow,
	type GithubRepoMappingRow,
	getGithubAppConfig,
	getGithubRepoMappingByFullName,
	listGithubInstallations,
	upsertGithubItem,
} from "@spantail/db";

import { GithubApiError, type GithubIssue, getIssue } from "./api";
import { getInstallationToken } from "./app-auth";

/**
 * An installation token of the App covering a mapped repository, or null
 * when there is no App or no installation to use. Mappings without an
 * installation id (older or manual rows) prefer the installation owned by
 * the repository's owner — with several installations, the first active one
 * may not cover this repository at all.
 */
export async function installationTokenForRepo(
	authSecret: string,
	db: Database,
	mapping: Pick<GithubRepoMappingRow, "repoFullName" | "installationId">,
): Promise<string | null> {
	const config = await getGithubAppConfig(db);
	if (!config) return null;
	const repoOwner = mapping.repoFullName.split("/")[0] ?? "";
	const active = (await listGithubInstallations(db)).filter(
		(row) => row.suspendedAt === null,
	);
	const installationId =
		mapping.installationId ??
		(
			active.find((row) => row.accountLogin.toLowerCase() === repoOwner) ??
			active[0]
		)?.installationId;
	if (installationId === undefined) return null;
	return getInstallationToken(authSecret, config, installationId);
}

/** GitHub's facts about an issue or pull request, as `github_items` keeps them. */
export function githubItemFacts(issue: {
	title: string;
	state: string;
	pull_request?: { merged_at?: string | null } | null;
	merged?: boolean;
	merged_at?: string | null;
}): Pick<GithubItemRow, "kind" | "title" | "state"> {
	const pullRequest = Boolean(issue.pull_request) || issue.merged !== undefined;
	const merged =
		issue.merged === true ||
		Boolean(issue.merged_at) ||
		Boolean(issue.pull_request?.merged_at);
	return {
		kind: pullRequest ? "pull_request" : "issue",
		title: issue.title,
		state: merged ? "merged" : issue.state === "closed" ? "closed" : "open",
	};
}

// Missing items fetched per request: the page must not wait on dozens of
// GitHub calls; the rest fill in on later visits.
const FILL_LIMIT = 20;

/**
 * Fetches, through the App, the facts of mapped repositories' issues and
 * pull requests the cache has not seen, and records them. Best-effort: no
 * App, an unmapped repository, or a failing GitHub call leaves the item
 * named by its number.
 */
export async function fillGithubItems(
	authSecret: string,
	db: Database,
	refs: { repo: string; number: number }[],
): Promise<GithubItemRow[]> {
	const filled: GithubItemRow[] = [];
	const tokens = new Map<string, Promise<string | null>>();
	await Promise.all(
		refs.slice(0, FILL_LIMIT).map(async (ref) => {
			try {
				if (!tokens.has(ref.repo)) {
					tokens.set(
						ref.repo,
						getGithubRepoMappingByFullName(db, ref.repo).then((mapping) =>
							mapping
								? installationTokenForRepo(authSecret, db, mapping)
								: null,
						),
					);
				}
				const token = await tokens.get(ref.repo);
				if (!token) return;
				const issue: GithubIssue = await getIssue(token, ref.repo, ref.number);
				const item = {
					repoFullName: ref.repo,
					number: ref.number,
					...githubItemFacts(issue),
				};
				await upsertGithubItem(db, item);
				filled.push({ ...item, updatedAt: new Date() });
			} catch (error) {
				if (!(error instanceof GithubApiError)) {
					console.error("github item fill failed", error);
				}
			}
		}),
	);
	return filled;
}
