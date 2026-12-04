import {
	agentEntryStatsQuerySchema,
	listAgentEntriesQuerySchema,
	resolveUserTimezone,
} from "@spantail/core";
import {
	getAgentEntryStats,
	listAgentEntries,
	listWorkspaceAgents,
} from "@spantail/db";
import { Hono } from "hono";

import { serializeAgentEntry } from "../lib/agent-entry";
import { AppError } from "../lib/errors";
import { requireWorkspaceAccess, resolveEntryAccess } from "../lib/permissions";
import { validate } from "../lib/validate";
import { requireScope } from "../middleware/auth";
import type { AppEnv } from "../types";

// V1 agent sessions, read-only: V1 ingest is retired and the sessions were
// copied to agent_sessions (docs/data-model.md, Migration from V1). These
// reads serve the screens that still show V1 sessions until they move to
// /api/v2.
export const agentEntryRoutes = new Hono<AppEnv>()
	// Reads follow the project ACL: a member sees agent activity in the projects
	// they belong to plus their own agents' activity (unassigned activity stays
	// owner-only). A workspace/instance admin reads all agent activity in the
	// workspace (matrix `R`/`R*`). The access scope is resolved server-side from
	// the caller's membership, so it can't be spoofed to widen the read.
	.get("/", async (c) => {
		const auth = requireScope(c, "read");
		const query = validate(listAgentEntriesQuerySchema, c.req.query());
		const { membership } = await requireWorkspaceAccess(c, query.workspaceId);
		const access = resolveEntryAccess(
			query.workspaceId,
			membership,
			auth.user.id,
		);
		const timezone = resolveUserTimezone(auth.user.timezone);
		const rows = await listAgentEntries(c.var.db, {
			...query,
			timezone,
			access,
		});
		return c.json(rows.map((row) => serializeAgentEntry(row, timezone)));
	})
	.get("/stats", async (c) => {
		const auth = requireScope(c, "read");
		const query = validate(agentEntryStatsQuerySchema, c.req.query());
		const { membership } = await requireWorkspaceAccess(c, query.workspaceId);
		const access = resolveEntryAccess(
			query.workspaceId,
			membership,
			auth.user.id,
		);
		return c.json(
			await getAgentEntryStats(c.var.db, {
				...query,
				timezone: resolveUserTimezone(auth.user.timezone),
				access,
			}),
		);
	})
	// The caller's own V1 agents with at least one entry here, naming the
	// agent behind a work entry's sessions.
	.get("/agents", async (c) => {
		const auth = requireScope(c, "read");
		const workspaceId = c.req.query("workspaceId");
		if (!workspaceId) {
			throw new AppError("bad_request", "workspaceId is required");
		}
		await requireWorkspaceAccess(c, workspaceId);
		return c.json(
			await listWorkspaceAgents(c.var.db, workspaceId, auth.user.id),
		);
	});
