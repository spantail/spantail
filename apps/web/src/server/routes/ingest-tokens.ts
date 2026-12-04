import {
	deleteUserIngestToken,
	listUserIngestTokensForUser,
} from "@spantail/db";
import { Hono } from "hono";

import { AppError } from "../lib/errors";
import { requireInstanceAdmin } from "../lib/permissions";
import { requireSession } from "../middleware/auth";
import type { AppEnv } from "../types";

// Strips the secret hash and owner id — only metadata leaves the server.
function toMeta({
	tokenHash: _hash,
	userId: _user,
	...rest
}: Awaited<ReturnType<typeof listUserIngestTokensForUser>>[number]) {
	return rest;
}

/**
 * A user's connected machines: one user ingest token each. Managing them is
 * interactive (session-only), like API tokens; an instance admin may read
 * another user's token metadata via ?ownerUserId.
 */
export const ingestTokenRoutes = new Hono<AppEnv>()
	.get("/", async (c) => {
		const ownerUserId = c.req.query("ownerUserId");
		if (ownerUserId) {
			requireInstanceAdmin(c);
			const tokens = await listUserIngestTokensForUser(c.var.db, ownerUserId);
			return c.json(tokens.map(toMeta));
		}
		const { user } = requireSession(c);
		const tokens = await listUserIngestTokensForUser(c.var.db, user.id);
		return c.json(tokens.map(toMeta));
	})
	// Revoking deletes the token, so the machine's next request is rejected.
	.delete("/:id", async (c) => {
		const { user } = requireSession(c);
		const deleted = await deleteUserIngestToken(
			c.var.db,
			user.id,
			c.req.param("id"),
		);
		if (!deleted) throw new AppError("not_found", "Ingest token not found");
		return c.body(null, 204);
	});
