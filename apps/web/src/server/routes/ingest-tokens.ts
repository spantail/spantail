import {
	createEnvironmentTokenInputSchema,
	generateUserIngestToken,
	hashToken,
} from "@spantail/core";
import {
	createUserIngestToken,
	listUserIngestTokensForUser,
	revokeUserIngestToken,
} from "@spantail/db";
import { Hono } from "hono";

import { AppError } from "../lib/errors";
import { requireInstanceAdmin } from "../lib/permissions";
import { validate } from "../lib/validate";
import { requireSession } from "../middleware/auth";
import type { AppEnv } from "../types";

// Strips the secret hashes and owner id — only metadata leaves the server.
function toMeta({
	tokenHash: _hash,
	apiTokenHash: _apiHash,
	userId: _user,
	...rest
}: Awaited<ReturnType<typeof listUserIngestTokensForUser>>[number]) {
	return rest;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * A user's signed-in devices: one user ingest token per signed-in machine,
 * plus the environment tokens the user issued. Managing them is interactive
 * (session-only), so no token reaches it; an instance admin may read another user's
 * token metadata via ?ownerUserId.
 */
export const ingestTokenRoutes = new Hono<AppEnv>()
	// Issues an environment token, for an environment where nobody can sign
	// in (CI). It is the same write-only kind as a signed-in machine's; the
	// plaintext is returned this once.
	.post("/", async (c) => {
		const { user } = requireSession(c);
		const input = validate(
			createEnvironmentTokenInputSchema,
			await c.req.json(),
		);
		const token = generateUserIngestToken();
		const row = await createUserIngestToken(c.var.db, {
			userId: user.id,
			kind: "environment",
			machineName: input.name,
			tokenHash: await hashToken(token),
			expiresAt:
				input.expiresInDays === null
					? null
					: new Date(Date.now() + input.expiresInDays * DAY_MS),
		});
		return c.json({ ...toMeta({ ...row, sessionCount: 0 }), token }, 201);
	})
	// `includeRevoked=true` adds revoked tokens that still carry sessions, so a
	// lost machine's sessions can be found and deleted after its revoke.
	.get("/", async (c) => {
		const ownerUserId = c.req.query("ownerUserId");
		const options = {
			includeRevoked: c.req.query("includeRevoked") === "true",
		};
		if (ownerUserId) {
			requireInstanceAdmin(c);
			const tokens = await listUserIngestTokensForUser(
				c.var.db,
				ownerUserId,
				options,
			);
			return c.json(tokens.map(toMeta));
		}
		const { user } = requireSession(c);
		const tokens = await listUserIngestTokensForUser(
			c.var.db,
			user.id,
			options,
		);
		return c.json(tokens.map(toMeta));
	})
	// Revoking stops the token at once; the row stays so what the machine sent
	// remains attributable to it.
	.delete("/:id", async (c) => {
		const { user } = requireSession(c);
		const deleted = await revokeUserIngestToken(
			c.var.db,
			user.id,
			c.req.param("id"),
		);
		if (!deleted) throw new AppError("not_found", "Ingest token not found");
		return c.body(null, 204);
	});
