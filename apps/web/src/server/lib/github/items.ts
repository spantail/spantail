import type { GithubItemFacts } from "@spantail/core";
import {
	type Database,
	type GithubItemRow,
	type GithubRepoMappingRow,
	getGithubAppConfig,
	getGithubRepoMappingByFullName,
	listGithubInstallations,
	listGithubItems,
	listGithubRepoMappingsByWorkspace,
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
async function fillGithubItems(
	authSecret: string,
	db: Database,
	refs: { repo: string; number: number }[],
): Promise<GithubItemRow[]> {
	// One token per repository; an unmapped one, or one without the App,
	// drops out before the limit, so it never takes a fillable item's place.
	const tokens = new Map<string, string | null>();
	for (const repo of new Set(refs.map((ref) => ref.repo))) {
		try {
			const mapping = await getGithubRepoMappingByFullName(db, repo);
			tokens.set(
				repo,
				mapping
					? await installationTokenForRepo(authSecret, db, mapping)
					: null,
			);
		} catch (error) {
			if (!(error instanceof GithubApiError)) {
				console.error("github installation token failed", error);
			}
			tokens.set(repo, null);
		}
	}
	// A random few of the rest: an item that keeps failing cannot hold back
	// the others on every visit.
	const fillable = refs
		.filter((ref) => tokens.get(ref.repo))
		.map((ref) => ({ ref, order: Math.random() }))
		.sort((a, b) => a.order - b.order)
		.slice(0, FILL_LIMIT)
		.map(({ ref }) => ref);
	const filled: GithubItemRow[] = [];
	await Promise.all(
		fillable.map(async (ref) => {
			try {
				const issue: GithubIssue = await getIssue(
					tokens.get(ref.repo) as string,
					ref.repo,
					ref.number,
				);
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

/** (repo, number) as one key; the full name lowercased, as stored. */
export const githubItemKey = (repo: string, number: number) =>
	`${repo.toLowerCase()}#${number}`;

/**
 * GitHub's facts for issues and pull requests, by {@link githubItemKey}:
 * cached ones, the rest fetched once. Only for repositories mapped to the
 * workspace: anyone may put any reference on their own work entry, so a
 * reference grants nothing, and another workspace's repository stays named
 * by its number.
 */
export async function githubFactsInWorkspace(
	authSecret: string,
	db: Database,
	workspaceId: string,
	allRefs: { repo: string; number: number }[],
): Promise<Map<string, GithubItemFacts>> {
	const mapped = new Set(
		(await listGithubRepoMappingsByWorkspace(db, workspaceId)).map((m) =>
			m.repoFullName.toLowerCase(),
		),
	);
	const refs = allRefs
		.map((ref) => ({ repo: ref.repo.toLowerCase(), number: ref.number }))
		.filter((ref) => mapped.has(ref.repo));
	if (refs.length === 0) return new Map();
	const cached = await listGithubItems(db, refs);
	const known = new Set(
		cached.map((row) => githubItemKey(row.repoFullName, row.number)),
	);
	const filled = await fillGithubItems(
		authSecret,
		db,
		refs.filter((ref) => !known.has(githubItemKey(ref.repo, ref.number))),
	);
	return new Map(
		[...cached, ...filled].map((row) => [
			githubItemKey(row.repoFullName, row.number),
			{ kind: row.kind, title: row.title, state: row.state },
		]),
	);
}
