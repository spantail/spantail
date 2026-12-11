import {
	type ConnectedApp,
	oauthClientHost,
	type TokenScope,
	tokenScopeSchema,
} from "@spantail/core";
import { listOAuthGrantsForUser, revokeOAuthGrant } from "@spantail/db";
import { Hono } from "hono";

import { AppError } from "../lib/errors";
import { requireSession } from "../middleware/auth";
import type { AppEnv } from "../types";

/**
 * The clients a user approved on the consent screen (connected apps), listed
 * and revoked with their signed-in devices. Interactive only, like the
 * devices themselves.
 */
export const connectedAppRoutes = new Hono<AppEnv>()
	.get("/", async (c) => {
		const { user } = requireSession(c);
		const grants = await listOAuthGrantsForUser(c.var.db, user.id);
		return c.json(
			grants.map(
				(grant): ConnectedApp => ({
					id: grant.id,
					name: grant.clientName,
					clientHost: oauthClientHost(grant.clientId),
					scopes: grant.scopes.filter(
						(scope): scope is TokenScope =>
							tokenScopeSchema.safeParse(scope).success,
					),
					createdAt: (grant.createdAt ?? new Date(0)).toISOString(),
					lastUsedAt: grant.lastUsedAt?.toISOString() ?? null,
				}),
			),
		);
	})
	// Revoking removes the grant and every token issued under it: the app stops
	// at once and must ask for approval again.
	.delete("/:id", async (c) => {
		const { user } = requireSession(c);
		const revoked = await revokeOAuthGrant(
			c.var.db,
			user.id,
			c.req.param("id"),
		);
		if (!revoked) throw new AppError("not_found", "Connected app not found");
		return c.body(null, 204);
	});
