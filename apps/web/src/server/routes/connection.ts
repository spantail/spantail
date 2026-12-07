import type { IngestConnection } from "@spantail/core";
import {
	getUserById,
	getUserIngestTokenById,
	revokeUserIngestToken,
} from "@spantail/db";
import { Hono } from "hono";

import { AppError } from "../lib/errors";
import { requireIngestAuth } from "../middleware/auth";
import type { AppEnv } from "../types";

export const connectionRoutes = new Hono<AppEnv>()
	// Lets a connected machine check its user ingest token. Any request
	// without a valid one answers 401, which the client reports as "this
	// machine is not connected". Reveals only the token's own user and machine.
	.get("/", async (c) => {
		const auth = requireIngestAuth(c);
		const [user, token] = await Promise.all([
			getUserById(c.var.db, auth.userId),
			getUserIngestTokenById(c.var.db, auth.tokenId),
		]);
		// Gone between auth and this read: treat as not connected.
		if (!user || !token) {
			throw new AppError("unauthorized", "Invalid ingest token");
		}
		const body: IngestConnection = {
			user: { id: user.id, name: user.name },
			machineName: token.machineName,
		};
		return c.json(body);
	})
	// Signing out: a machine revokes its own token. The only revoke an ingest
	// token can do — it reaches no other token, and the row stays, so what the
	// machine sent remains attributable to it.
	.delete("/", async (c) => {
		const auth = requireIngestAuth(c);
		await revokeUserIngestToken(c.var.db, auth.userId, auth.tokenId);
		return c.body(null, 204);
	});
