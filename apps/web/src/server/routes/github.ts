import {
	githubLogWorkNote,
	logWorkErrorReply,
	logWorkFromGithubInputSchema,
	MAX_LINKED_AGENT_SESSIONS,
	parseLogWorkArgs,
	repoFullNameFromUrl,
	resolveUserTimezone,
	tagSchema,
	unmappedRepoReply,
	type WorkEntrySource,
} from "@spantail/core";
import {
	createWorkEntryWithGithubRef,
	getGithubRepoMappingByFullName,
	getProjectById,
	withGithubRefs,
} from "@spantail/db";
import type { Context } from "hono";
import { Hono } from "hono";

import { AppError } from "../lib/errors";
import { GithubApiError, getIssue } from "../lib/github/api";
import { installationTokenForRepo } from "../lib/github/items";
import { resolveLinkableAgentEntries } from "../lib/github/link-agent-entries";
import {
	credentialReaches,
	requireOwnAgentSessions,
	requireProjectAccess,
	requireWorkspaceAccess,
} from "../lib/permissions";
import { validate } from "../lib/validate";
import { requireScope } from "../middleware/auth";
import { ingestRateLimit } from "../middleware/rate-limit";
import { publishToWorkspace } from "../realtime/publish";
import type { AppEnv } from "../types";

function resolveSource(c: Context<AppEnv>): WorkEntrySource {
	if (c.var.auth?.via === "session") return "web";
	const hint = c.req.header("x-spantail-client");
	if (hint === "cli" || hint === "mcp") return hint;
	return "api";
}

/**
 * UC2: log work against a GitHub issue from a client that only knows its git
 * remotes (issue #159). The server owns everything the client must not:
 * remote→repo normalization, the repo→project mapping, command parsing in
 * the caller's timezone, issue enrichment, and agent-session linking.
 */
export const githubRoutes = new Hono<AppEnv>().post(
	"/from-github",
	ingestRateLimit,
	async (c) => {
		const auth = requireScope(c, "write");
		const { user } = auth;
		const input = validate(logWorkFromGithubInputSchema, await c.req.json());
		const origin = new URL(c.req.url).origin;

		// Normalize remotes preserving order: the first mapped repo wins, which
		// makes fork/multi-remote resolution deterministic.
		const fullNames: string[] = [];
		for (const remote of input.remotes) {
			const fullName = repoFullNameFromUrl(remote);
			if (fullName && !fullNames.includes(fullName)) fullNames.push(fullName);
		}
		if (fullNames.length === 0) {
			throw new AppError(
				"bad_request",
				"None of the given remotes is a github.com repository",
			);
		}

		let mapping = null;
		for (const fullName of fullNames) {
			mapping = await getGithubRepoMappingByFullName(c.var.db, fullName);
			if (mapping) break;
		}
		if (!mapping) {
			throw new AppError(
				"not_found",
				unmappedRepoReply(
					fullNames[0] ?? "",
					`${origin}/settings/integrations`,
				),
			);
		}

		const { membership } = await requireWorkspaceAccess(c, mapping.workspaceId);
		await requireProjectAccess(c, mapping.projectId, membership);
		// Sessions named by id: the caller's own, in the repository's workspace.
		const namedSessionIds = [...new Set(input.agentSessionIds ?? [])];
		await requireOwnAgentSessions(
			c,
			user.id,
			mapping.workspaceId,
			namedSessionIds,
		);
		const project = await getProjectById(c.var.db, mapping.projectId);
		if (!project) throw new AppError("not_found", "Project not found");

		const parsed = parseLogWorkArgs(input.args, {
			timeZone: resolveUserTimezone(user.timezone),
		});
		if (!parsed.ok) {
			throw new AppError("bad_request", logWorkErrorReply(parsed.error));
		}

		// Enrichment is best-effort: no App, no covering installation, or a
		// failing GitHub API all degrade to the bare issue reference.
		const issueUrl = `https://github.com/${mapping.repoFullName}/issues/${input.issueNumber}`;
		let installationToken: string | null = null;
		let title: string | null = null;
		let tags: string[] = [];
		try {
			installationToken = await installationTokenForRepo(
				c.env.BETTER_AUTH_SECRET,
				c.var.db,
				mapping,
			);
			if (installationToken) {
				const issue = await getIssue(
					installationToken,
					mapping.repoFullName,
					input.issueNumber,
				);
				title = issue.title;
				tags = issue.labels
					.map((label) => label.name)
					.filter((name) => tagSchema.safeParse(name).success)
					.slice(0, 20);
			}
		} catch (error) {
			// Any failure — HTTP status, network reject, bad JSON — degrades
			// to the bare issue reference; the log itself must not depend on
			// GitHub being reachable.
			if (!(error instanceof GithubApiError)) {
				console.error("github issue enrichment failed", error);
			}
		}

		const linkedEntries = await resolveLinkableAgentEntries({
			db: c.var.db,
			userId: user.id,
			workspaceId: mapping.workspaceId,
			repoFullName: mapping.repoFullName,
			issueNumber: input.issueNumber,
			installationToken,
			productSessionId: input.productSessionId,
			reaches: (projectId) =>
				credentialReaches(auth, mapping.workspaceId, projectId),
		});

		// Named sessions first, so the cap never drops one asked for by id.
		const linkedIds = [
			...new Set([
				...namedSessionIds,
				...linkedEntries.map((linked) => linked.id),
			]),
		].slice(0, MAX_LINKED_AGENT_SESSIONS);
		const entry = await createWorkEntryWithGithubRef(
			c.var.db,
			{
				workspaceId: mapping.workspaceId,
				projectId: mapping.projectId,
				userId: user.id,
				entryDate: parsed.entryDate,
				durationMinutes: parsed.durationMinutes,
				startedAt: null,
				endedAt: null,
				description:
					title === null
						? `#${input.issueNumber}`
						: `${title} (#${input.issueNumber})`,
				note: githubLogWorkNote(
					issueUrl,
					linkedEntries.map((linked) => linked.title),
				),
				tags,
				source: resolveSource(c),
			},
			{
				repoFullName: mapping.repoFullName,
				issueNumber: input.issueNumber,
				commentId: null,
			},
			linkedIds,
			input.githubRefs ?? [],
		);
		publishToWorkspace(c, {
			type: "work-entry",
			workspaceId: mapping.workspaceId,
		});

		const [serialized] = await withGithubRefs(c.var.db, [entry]);
		return c.json(
			{
				entry: serialized,
				resolved: {
					repo: mapping.repoFullName,
					workspaceId: mapping.workspaceId,
					projectId: mapping.projectId,
					projectName: project.name,
					issue: { number: input.issueNumber, title, url: issueUrl },
					tags,
					linkedAgentSessionIds: linkedIds,
					degraded: title === null,
				},
			},
			201,
		);
	},
);
