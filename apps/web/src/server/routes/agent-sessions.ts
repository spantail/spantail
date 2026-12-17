import type { Context } from "hono";
import { Hono } from "hono";
import {
	type AgentSession,
	type AiAgentSummary,
	agentSessionSummaryQuerySchema,
	assignAgentSessionInputSchema,
	buildAgentSessionSummary,
	deleteAgentSessionsInputSchema,
	type GithubRefItem,
	githubItemKey,
	type LinkAgentSessionRepositoryResult,
	type ListAgentSessionsQuery,
	linkAgentSessionRepositoryInputSchema,
	linkLookupQuerySchema,
	listAgentSessionCallsQuerySchema,
	listAgentSessionsQuerySchema,
	parseGithubRef,
	repoFullNameFromUrl,
	resolveUserTimezone,
} from "#core";
import {
	type AgentSessionFilter,
	type AgentSessionRow,
	assignOwnAgentSession,
	deleteOwnAgentSessions,
	getAgentSessionById,
	getProjectById,
	getUserIngestTokenById,
	getWorkspaceById,
	isProjectMember,
	listAgentSessionCalls,
	listAgentSessionLinks,
	listAgentSessionSummaryFacts,
	listAgentSessions,
	listAiAgentSummaries,
	listOwnAgentSessionsForDelete,
	listWorkEntriesForAgentSession,
	type MembershipRow,
	moveOwnOtherSessionsToMapping,
	ownAgentSessionsWithWorkEntries,
	withGithubRefs,
} from "#db";

import { AppError } from "../lib/errors";
import { githubFactsInWorkspace } from "../lib/github/items";
import { createRepoMapping } from "../lib/github/repo-mapping";
import {
	credentialReaches,
	credentialSelection,
	credentialSelectionRef,
	isWorkspaceAdmin,
	requireUnlimitedAccess,
	requireWorkspaceAccess,
	resolveEntryAccess,
} from "../lib/permissions";
import { validate } from "../lib/validate";
import { requireScope } from "../middleware/auth";
import type { AppEnv } from "../types";

/**
 * Projects session rows onto the public AgentSession shape, each with its
 * agent's name and product. The ingest token, the provider account facts, and
 * the bookkeeping timestamps stay on the server.
 */
export async function serializeAgentSessions(
	c: Context<AppEnv>,
	rows: AgentSessionRow[],
): Promise<AgentSession[]> {
	const agents = await listAiAgentSummaries(
		c.var.db,
		rows.flatMap((row) => (row.agentId ? [row.agentId] : [])),
	);
	// A session is linked only by its own user's work entries; a page spans
	// few users, so one lookup each.
	const linked = new Set<string>();
	const idsByUser = new Map<string, string[]>();
	for (const row of rows) {
		if (row.userId === null) continue;
		idsByUser.set(row.userId, [...(idsByUser.get(row.userId) ?? []), row.id]);
	}
	for (const [userId, ids] of idsByUser) {
		for (const id of await ownAgentSessionsWithWorkEntries(
			c.var.db,
			userId,
			ids,
		)) {
			linked.add(id);
		}
	}
	return rows.map((row) =>
		serializeAgentSession(
			row,
			(row.agentId && agents.get(row.agentId)) || null,
			linked.has(row.id),
		),
	);
}

function serializeAgentSession(
	row: AgentSessionRow,
	agent: AiAgentSummary | null,
	hasWorkEntry: boolean,
): AgentSession {
	return {
		id: row.id,
		product: row.product,
		agent,
		botName: row.claimedBotName,
		productSessionId: row.productSessionId,
		userId: row.userId,
		workspaceId: row.workspaceId,
		projectId: row.projectId,
		title: row.title,
		repositoryUrl: row.repositoryUrl,
		branches: row.branches,
		refs: row.refs,
		usage: row.usage,
		agentTimeMs: row.agentTimeMs,
		startedAt: row.startedAt.toISOString(),
		endedAt: row.endedAt?.toISOString() ?? null,
		hasWorkEntry,
	};
}

/** 404 unless the ingest token (revoked or not) is the caller's own. */
async function requireOwnIngestToken(
	c: Context<AppEnv>,
	userId: string,
	ingestTokenId: string,
): Promise<void> {
	const token = await getUserIngestTokenById(c.var.db, ingestTokenId);
	if (token?.userId !== userId) {
		throw new AppError("not_found", "Ingest token not found");
	}
}

/** The caller's own session in Other, or 404. */
async function requireOwnOtherSession(
	c: Context<AppEnv>,
	userId: string,
): Promise<AgentSessionRow> {
	const row = await getAgentSessionById(c.var.db, c.req.param("id") ?? "");
	if (!row || row.userId !== userId || row.workspaceId !== null) {
		throw new AppError("not_found", "Agent session not found");
	}
	return row;
}

/**
 * Resolves the read scope a list or summary query addresses: a workspace the
 * caller is a member of, filtered by their access there, their own
 * unclassified sessions, or their own sessions that began on one of their
 * signed-in devices.
 */
async function resolveFilter(
	c: Context<AppEnv>,
	query: Omit<ListAgentSessionsQuery, "limit" | "offset" | "sort">,
): Promise<AgentSessionFilter> {
	const auth = requireScope(c, "read");
	const { user } = auth;
	const selection = credentialSelectionRef(auth);
	const timezone = resolveUserTimezone(user.timezone);
	const { product, agentId, userId, botName, from, to } = query;
	const projectId = query.noProject ? null : query.projectId;
	if (query.workspaceId) {
		const { membership } = await requireWorkspaceAccess(c, query.workspaceId);
		return {
			scope: {
				kind: "workspace",
				workspaceId: query.workspaceId,
				access: resolveEntryAccess(c, query.workspaceId, membership),
			},
			projectId,
			product,
			agentId,
			userId,
			botName,
			from,
			to,
			timezone,
		};
	}
	if (query.scope === "mine") {
		return {
			scope: { kind: "own", userId: user.id, selection },
			projectId,
			product,
			agentId,
			userId,
			botName,
			from,
			to,
			timezone,
		};
	}
	if (query.ingestTokenId) {
		await requireOwnIngestToken(c, user.id, query.ingestTokenId);
		return {
			scope: {
				kind: "ingestToken",
				userId: user.id,
				ingestTokenId: query.ingestTokenId,
				selection,
			},
			projectId,
			product,
			agentId,
			userId,
			botName,
			from,
			to,
			timezone,
		};
	}
	// Other has no workspace, so only a credential with access to everything
	// reaches it.
	requireUnlimitedAccess(c);
	return {
		scope: { kind: "unclassified", userId: user.id },
		product,
		agentId,
		userId,
		botName,
		from,
		to,
		timezone,
	};
}

/**
 * V2 agent sessions (docs/data-model.md, Domain: Agent activity). Sessions
 * are written only through the ingest paths; here they are read, and their
 * user deletes their own. A workspace's sessions follow
 * its project permissions; an unclassified session — its title included — is
 * visible only to its user, not to workspace or instance admins
 * (docs/permissions.md).
 */
export const agentSessionRoutes = new Hono<AppEnv>()
	.get("/", async (c) => {
		const query = validate(listAgentSessionsQuerySchema, c.req.query());
		const filter = await resolveFilter(c, query);
		const rows = await listAgentSessions(c.var.db, {
			...filter,
			limit: query.limit,
			offset: query.offset,
			sort: query.sort,
		});
		return c.json(await serializeAgentSessions(c, rows));
	})
	// Grouped by up to four keys, with session counts, agent time, unknown
	// counts, and tokens only per agent (never added up across agents).
	.get("/summary", async (c) => {
		const query = validate(agentSessionSummaryQuerySchema, c.req.query());
		const filter = await resolveFilter(c, query);
		const facts = await listAgentSessionSummaryFacts(c.var.db, filter);
		const agents = await listAiAgentSummaries(
			c.var.db,
			facts.flatMap((f) => (f.agentId ? [f.agentId] : [])),
		);
		return c.json(
			buildAgentSessionSummary(facts, query.groupBy, filter.timezone, agents),
		);
	})
	// Deletes the caller's own sessions: the listed ids, or every session that
	// began on one of their signed-in devices (revoked or not). Owner-only —
	// admins never delete a user's sessions. POST with a body. A list of ids is
	// all-or-nothing and answers 404 when any is missing or foreign, so other
	// users' session ids are never confirmed. A session in an archived workspace is read-only, so its presence rejects the whole request.
	.post("/delete", async (c) => {
		const auth = requireScope(c, "write");
		const { user } = auth;
		const input = validate(deleteAgentSessionsInputSchema, await c.req.json());
		let target: { ids: string[] } | { ingestTokenId: string };
		if ("ids" in input) {
			target = { ids: [...new Set(input.ids)] };
		} else {
			await requireOwnIngestToken(c, user.id, input.ingestTokenId);
			target = { ingestTokenId: input.ingestTokenId };
		}
		// A credential limited to selected workspaces and projects deletes only
		// sessions it reaches; Other is reached only with access to everything.
		const rows = (
			await listOwnAgentSessionsForDelete(c.var.db, user.id, target)
		).filter((row) =>
			row.workspaceId === null
				? credentialSelection(auth) === null
				: credentialReaches(auth, row.workspaceId, row.projectId),
		);
		if ("ids" in target && rows.length !== target.ids.length) {
			throw new AppError("not_found", "Agent session not found");
		}
		const workspaceIds = new Set(
			rows.flatMap((row) => (row.workspaceId ? [row.workspaceId] : [])),
		);
		for (const workspaceId of workspaceIds) {
			const workspace = await getWorkspaceById(c.var.db, workspaceId);
			if (workspace?.archivedAt) {
				throw new AppError("conflict", "Workspace is archived");
			}
		}
		const count = await deleteOwnAgentSessions(
			c.var.db,
			user.id,
			rows.map((row) => row.id),
		);
		return c.json({ count });
	})
	// Sorting Other (docs/data-model.md, Destination): the session's user
	// assigns one of their own sessions in Other to a workspace they are a
	// live member of, optionally to one of its projects. Ingest never moves an
	// assigned session.
	.post("/:id/assign", async (c) => {
		const { user } = requireScope(c, "write");
		requireUnlimitedAccess(c);
		const input = validate(assignAgentSessionInputSchema, await c.req.json());
		const session = await requireOwnOtherSession(c, user.id);
		const assigned = await assignOwnAgentSession(c.var.db, {
			userId: user.id,
			sessionId: session.id,
			workspaceId: input.workspaceId,
			projectId: input.projectId ?? null,
		});
		if (!assigned) {
			throw new AppError(
				"bad_request",
				"The session cannot be assigned to this workspace or project",
			);
		}
		return c.body(null, 204);
	})
	// Sorting Other by repository: maps the repository of one of the caller's
	// own sessions in Other to a project, under the mapping's own permissions
	// (instance admins and the workspace's admins; only a repository with no
	// mapping yet), then moves the caller's own unresolved sessions of that
	// repository out of Other. Other users' sessions are never moved: their
	// Other is private to them, and they follow the mapping from their next
	// session on.
	.post("/:id/link-repository", async (c) => {
		const { user } = requireScope(c, "admin");
		requireUnlimitedAccess(c);
		const input = validate(
			linkAgentSessionRepositoryInputSchema,
			await c.req.json(),
		);
		const session = await requireOwnOtherSession(c, user.id);
		const fullName = session.repositoryUrl
			? repoFullNameFromUrl(session.repositoryUrl)
			: null;
		if (!fullName) {
			throw new AppError(
				"bad_request",
				"The session has no GitHub repository to link",
			);
		}
		const project = await getProjectById(c.var.db, input.projectId);
		if (!project) throw new AppError("not_found", "Project not found");
		await requireWorkspaceAccess(c, project.workspaceId, "admin", {
			write: true,
		});
		await createRepoMapping(c, project, fullName);
		const moved = await moveOwnOtherSessionsToMapping(c.var.db, {
			userId: user.id,
			repoFullName: fullName,
		});
		return c.json({ moved } satisfies LinkAgentSessionRepositoryResult);
	})
	// The linked work entries of a page of sessions, both sides filtered by the
	// caller's access in the workspace. Registered before "/:id".
	.get("/links", async (c) => {
		requireScope(c, "read");
		const query = validate(linkLookupQuerySchema, c.req.query());
		const { membership } = await requireWorkspaceAccess(c, query.workspaceId);
		const links = await listAgentSessionLinks(c.var.db, {
			workspaceId: query.workspaceId,
			access: resolveEntryAccess(c, query.workspaceId, membership),
			ids: query.ids,
		});
		return c.json(links);
	})
	.get("/:id", async (c) => {
		const { row } = await requireReadableSession(c, c.req.param("id"));
		return c.json((await serializeAgentSessions(c, [row]))[0]);
	})
	// The session's model calls one by one, oldest first, its subagents' among
	// them: their tokens add up to the session's.
	.get("/:id/calls", async (c) => {
		const page = validate(listAgentSessionCallsQuerySchema, c.req.query());
		const { row } = await requireReadableSession(c, c.req.param("id"));
		return c.json(await listAgentSessionCalls(c.var.db, row.id, page));
	})
	// The session's GitHub issues and pull requests with GitHub's facts, for
	// the panel: only repositories mapped to the session's workspace (none in
	// Other); a reference alone grants nothing.
	.get("/:id/github-items", async (c) => {
		const { row } = await requireReadableSession(c, c.req.param("id"));
		const refs = [
			...new Map(
				(row.refs ?? []).flatMap((ref) => {
					const parsed = parseGithubRef(ref);
					return parsed
						? [
								[
									githubItemKey(parsed.fullName, parsed.number),
									{ repo: parsed.fullName, number: parsed.number },
								] as const,
							]
						: [];
				}),
			).values(),
		];
		const facts = row.workspaceId
			? await githubFactsInWorkspace(
					c.env.BETTER_AUTH_SECRET,
					c.var.db,
					row.workspaceId,
					refs,
				)
			: new Map();
		return c.json(
			refs.map(
				(ref): GithubRefItem => ({
					...ref,
					item: facts.get(githubItemKey(ref.repo, ref.number)) ?? null,
				}),
			),
		);
	})
	// The work entries linked to the session that the caller may read — a
	// link never widens visibility. With their GitHub refs, for the panel.
	.get("/:id/work-entries", async (c) => {
		const { user } = requireScope(c, "read");
		const { row, membership } = await requireReadableSession(
			c,
			c.req.param("id"),
		);
		const rows = await listWorkEntriesForAgentSession(c.var.db, {
			agentSessionId: row.id,
			scope:
				row.workspaceId === null || membership === null
					? { kind: "own", userId: user.id }
					: {
							kind: "workspace",
							workspaceId: row.workspaceId,
							access: resolveEntryAccess(c, row.workspaceId, membership),
						},
			limit: MAX_LINKED_WORK_ENTRIES,
		});
		return c.json(await withGithubRefs(c.var.db, rows));
	});

/** Linked work entries one session's panel lists. */
const MAX_LINKED_WORK_ENTRIES = 50;

/**
 * A session the caller may read, with their workspace membership (null for a
 * session in Other, which only its user reads). One the caller cannot read
 * answers 404, never 403, so session ids are not confirmed to exist.
 */
async function requireReadableSession(
	c: Context<AppEnv>,
	id: string,
): Promise<{ row: AgentSessionRow; membership: MembershipRow | null }> {
	const auth = requireScope(c, "read");
	const { user } = auth;
	const notFound = new AppError("not_found", "Agent session not found");
	const row = await getAgentSessionById(c.var.db, id);
	if (!row) throw notFound;
	if (row.workspaceId === null) {
		// Other: its user's alone, and only with access to everything.
		if (row.userId !== user.id || credentialSelection(auth)) throw notFound;
		return { row, membership: null };
	}
	if (!credentialReaches(auth, row.workspaceId, row.projectId)) throw notFound;
	let membership: MembershipRow;
	try {
		({ membership } = await requireWorkspaceAccess(c, row.workspaceId));
	} catch (error) {
		throw error instanceof AppError ? notFound : error;
	}
	const readable =
		isWorkspaceAdmin(membership.role) ||
		row.userId === user.id ||
		(row.projectId !== null &&
			(await isProjectMember(c.var.db, row.projectId, user.id)));
	if (!readable) throw notFound;
	return { row, membership };
}
