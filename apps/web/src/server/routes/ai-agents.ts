import { updateAiAgentInputSchema } from "@spantail/core";
import {
	getOwnAiAgent,
	listOwnAiAgents,
	renameOwnAiAgent,
} from "@spantail/db";
import { Hono } from "hono";

import { AppError } from "../lib/errors";
import { validate } from "../lib/validate";
import { requireScope } from "../middleware/auth";
import type { AppEnv } from "../types";

/**
 * The caller's own agents (docs/data-model.md, Agent). Agents are registered
 * by ingest, never added here; their user lists them, with the account's
 * details only they see, and renames them.
 */
export const aiAgentRoutes = new Hono<AppEnv>()
	.get("/", async (c) => {
		const { user } = requireScope(c, "read");
		return c.json(await listOwnAiAgents(c.var.db, user.id));
	})
	.patch("/:id", async (c) => {
		const { user } = requireScope(c, "write");
		const { name } = validate(updateAiAgentInputSchema, await c.req.json());
		const renamed = await renameOwnAiAgent(
			c.var.db,
			user.id,
			c.req.param("id"),
			name,
		);
		if (!renamed) throw new AppError("not_found", "Agent not found");
		// The agent even when its sessions are all deleted (it stays registered).
		return c.json(await getOwnAiAgent(c.var.db, user.id, c.req.param("id")));
	});
