import {
	type AgentActivity,
	type AgentActivitySession,
	agentActivityQuerySchema,
	agentActivitySessionsQuerySchema,
	resolveUserTimezone,
} from "@spantail/core";
import {
	getAgentSessionById,
	listAgentSessions,
	listAiAgentSummaries,
	listOwnAgentActivity,
	ownAgentSessionsWithWorkEntries,
} from "@spantail/db";
import { Hono } from "hono";

import { AppError } from "../lib/errors";
import { validate } from "../lib/validate";
import { requireScope } from "../middleware/auth";
import type { AppEnv } from "../types";
import { serializeAgentSessions } from "./agent-sessions";

/**
 * The Agent activity page (docs/data-model.md, Domain: Agent activity): the
 * caller's own tokens per destination (each workspace they are a member of,
 * and Other), agent, bot, and day, in their timezone. It reads only the
 * caller's sessions — never another user's, admins included — so Other is
 * shown here and nowhere else (docs/permissions.md).
 */
export const agentActivityRoutes = new Hono<AppEnv>()
	.get("/", async (c) => {
		const { user } = requireScope(c, "read");
		const { from, to } = validate(agentActivityQuerySchema, c.req.query());
		const rows = await listOwnAgentActivity(c.var.db, {
			userId: user.id,
			from,
			to,
			timezone: resolveUserTimezone(user.timezone),
		});
		const agents = await listAiAgentSummaries(
			c.var.db,
			rows.map((row) => row.agentId),
		);
		return c.json({
			agents: [...agents.values()],
			rows,
		} satisfies AgentActivity);
	})
	// The caller's own sessions behind a card, most recently active first.
	.get("/sessions", async (c) => {
		const { user } = requireScope(c, "read");
		const query = validate(agentActivitySessionsQuerySchema, c.req.query());
		const rows = await listAgentSessions(c.var.db, {
			scope: {
				kind: "own",
				userId: user.id,
				workspaceId: query.other ? null : query.workspaceId,
			},
			agentId: query.agentId,
			botName: query.botName,
			from: query.from,
			to: query.to,
			timezone: resolveUserTimezone(user.timezone),
			limit: query.limit,
			offset: query.offset,
		});
		const linked = await ownAgentSessionsWithWorkEntries(
			c.var.db,
			user.id,
			rows.map((row) => row.id),
		);
		const sessions = await serializeAgentSessions(c, rows);
		return c.json(
			sessions.map((session) => ({
				...session,
				hasWorkEntry: linked.has(session.id),
			})) satisfies AgentActivitySession[],
		);
	});
