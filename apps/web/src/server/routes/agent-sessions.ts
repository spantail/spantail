import {
	type AgentSession,
	agentSessionSummaryQuerySchema,
	type ListAgentSessionsQuery,
	listAgentSessionsQuerySchema,
	resolveUserTimezone,
} from "@spantail/core";
import {
	type AgentSessionFilter,
	type AgentSessionRow,
	getAgentSessionById,
	getAgentSessionSummary,
	isProjectMember,
	listAgentSessions,
} from "@spantail/db";
import type { Context } from "hono";
import { Hono } from "hono";

import { AppError } from "../lib/errors";
import {
	isWorkspaceAdmin,
	requireWorkspaceAccess,
	resolveEntryAccess,
} from "../lib/permissions";
import { validate } from "../lib/validate";
import { requireScope } from "../middleware/auth";
import type { AppEnv } from "../types";

/**
 * Projects a session row onto the public AgentSession shape. The ingest
 * token, the provider account facts, and the bookkeeping timestamps stay on
 * the server.
 */
function serializeAgentSession(row: AgentSessionRow): AgentSession {
	return {
		id: row.id,
		agent: row.agent,
		externalSessionId: row.externalSessionId,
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
	};
}

/**
 * Resolves the read scope a list or summary query addresses: a workspace the
 * caller is a member of, filtered by their access there, or their own
 * unclassified sessions.
 */
async function resolveFilter(
	c: Context<AppEnv>,
	query: Omit<ListAgentSessionsQuery, "limit" | "offset">,
): Promise<AgentSessionFilter> {
	const { user } = requireScope(c, "read");
	const timezone = resolveUserTimezone(user.timezone);
	const { projectId, agent, from, to } = query;
	if (query.workspaceId) {
		const { membership } = await requireWorkspaceAccess(c, query.workspaceId);
		return {
			scope: {
				kind: "workspace",
				workspaceId: query.workspaceId,
				access: resolveEntryAccess(query.workspaceId, membership, user.id),
			},
			projectId,
			agent,
			from,
			to,
			timezone,
		};
	}
	return {
		scope: { kind: "unclassified", userId: user.id },
		agent,
		from,
		to,
		timezone,
	};
}

/**
 * V2 agent sessions (docs/data-model.md, Domain: Agent activity). Reads only:
 * sessions are written through the ingest paths. A workspace's sessions follow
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
		});
		return c.json(rows.map(serializeAgentSession));
	})
	.get("/summary", async (c) => {
		const query = validate(agentSessionSummaryQuerySchema, c.req.query());
		const filter = await resolveFilter(c, query);
		return c.json(await getAgentSessionSummary(c.var.db, filter));
	})
	// A session the caller cannot read answers 404, never 403, so session ids
	// are not confirmed to exist.
	.get("/:id", async (c) => {
		const { user } = requireScope(c, "read");
		const notFound = new AppError("not_found", "Agent session not found");
		const row = await getAgentSessionById(c.var.db, c.req.param("id"));
		if (!row) throw notFound;
		if (row.workspaceId === null) {
			if (row.userId !== user.id) throw notFound;
			return c.json(serializeAgentSession(row));
		}
		let membership: Awaited<
			ReturnType<typeof requireWorkspaceAccess>
		>["membership"];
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
		return c.json(serializeAgentSession(row));
	});
