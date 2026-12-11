import {
	branchMatchesIssue,
	MAX_LINKED_AGENT_SESSIONS,
	refsMatchIssue,
	repoUrlFromFullName,
} from "@spantail/core";
import {
	type Database,
	listOwnAgentSessionsByExternalId,
	listOwnAgentSessionsByRepo,
} from "@spantail/db";

import { GithubApiError, listPullsByHead } from "./api";

/** Only sessions started in this window are linking candidates. */
const CANDIDATE_WINDOW_DAYS = 30;

/** Cap on branch→PR lookups per log call (Workers subrequest budget). */
const MAX_PR_LOOKUPS = 5;

const CLOSES_ISSUE = (issueNumber: number) =>
	new RegExp(
		`(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\\s+#${issueNumber}\\b`,
		"i",
	);

/** A linkable session and the material the note builder reuses. */
export interface LinkableAgentEntry {
	id: string;
	title: string | null;
}

/**
 * Finds the caller's agent sessions attributable to (repo, issue#) at log
 * time — the snapshot linking of issue #159 (late-arriving sessions are out
 * of scope). Signals in precision order, first hit links a candidate:
 *
 *  S. The session the caller is logging from right now (`productSessionId`) —
 *     independent of repo and branch, since a live session gets its refs
 *     only at SessionEnd.
 *  A. The session's `refs` carry `github:{repo}#{N}`.
 *  B. A branch name follows an issue-number convention.
 *  C. A branch resolves to a PR that is #N or declares it closes #N —
 *     App-token gated, capped, and best-effort (API failures skip C).
 *
 * The returned order is this precision order, so a downstream cap (or the
 * note builder's length cut) drops the least-precise links first.
 * Linking never fails the log; the worst case is an unlinked entry.
 */
export async function resolveLinkableAgentEntries(opts: {
	db: Database;
	userId: string;
	workspaceId: string;
	repoFullName: string;
	issueNumber: number;
	/** Installation token when the App covers the repo; null degrades to A+B. */
	installationToken: string | null;
	/** The caller's current external session id, when logging from inside one. */
	productSessionId?: string;
	/** Whether the caller's credential reaches a session's project. */
	reaches: (projectId: string | null) => boolean;
	now?: Date;
}): Promise<LinkableAgentEntry[]> {
	const now = opts.now ?? new Date();
	const repoUrl = repoUrlFromFullName(opts.repoFullName);
	const candidates = (
		await listOwnAgentSessionsByRepo(opts.db, {
			workspaceId: opts.workspaceId,
			userId: opts.userId,
			repositoryUrl: repoUrl,
			since: new Date(now.getTime() - CANDIDATE_WINDOW_DAYS * 86_400_000),
		})
	).filter((session) => opts.reaches(session.projectId));

	const linked: LinkableAgentEntry[] = [];
	const linkedIds = new Set<string>();
	const link = (session: { id: string; title: string | null }) => {
		if (linkedIds.has(session.id)) return;
		linkedIds.add(session.id);
		linked.push({ id: session.id, title: session.title });
	};
	const unresolvedBranches = new Map<
		string,
		Array<{ id: string; title: string | null }>
	>();

	// Signal S: the query scopes to the caller's own sessions in the
	// workspace, which is exactly the linking ACL.
	if (opts.productSessionId) {
		const own = await listOwnAgentSessionsByExternalId(opts.db, {
			workspaceId: opts.workspaceId,
			userId: opts.userId,
			productSessionId: opts.productSessionId,
		});
		for (const session of own) {
			if (opts.reaches(session.projectId)) link(session);
		}
	}

	// The query matched the repository; refs and branches decide the issue.
	for (const session of candidates) {
		if (linkedIds.has(session.id)) continue;
		if (
			refsMatchIssue(
				session.refs ?? undefined,
				opts.repoFullName,
				opts.issueNumber,
			)
		) {
			link(session);
			continue;
		}
		const branches = session.branches ?? [];
		if (branches.some((b) => branchMatchesIssue(b, opts.issueNumber))) {
			link(session);
			continue;
		}
		for (const branch of branches) {
			const sessions = unresolvedBranches.get(branch);
			if (sessions) sessions.push(session);
			else unresolvedBranches.set(branch, [session]);
		}
	}

	// Signal C: newest-first branch→PR resolution for what S/A/B left behind.
	if (opts.installationToken && unresolvedBranches.size > 0) {
		const owner = opts.repoFullName.split("/")[0] ?? "";
		let lookups = 0;
		for (const [branch, entries] of unresolvedBranches) {
			if (lookups >= MAX_PR_LOOKUPS) break;
			if (entries.every((entry) => linkedIds.has(entry.id))) continue;
			lookups++;
			try {
				const pulls = await listPullsByHead(
					opts.installationToken,
					opts.repoFullName,
					owner,
					branch,
				);
				const matches = pulls.some(
					(pull) =>
						pull.number === opts.issueNumber ||
						CLOSES_ISSUE(opts.issueNumber).test(pull.title) ||
						(pull.body !== null &&
							CLOSES_ISSUE(opts.issueNumber).test(pull.body)),
				);
				if (matches) {
					for (const entry of entries) link(entry);
				}
			} catch (error) {
				// Best-effort: a failed lookup — HTTP status or network — only
				// loses a candidate link, never the log itself.
				if (!(error instanceof GithubApiError)) {
					console.error("github pr lookup failed", error);
				}
			}
		}
	}

	return linked.slice(0, MAX_LINKED_AGENT_SESSIONS);
}
