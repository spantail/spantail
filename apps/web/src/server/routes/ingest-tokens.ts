import {
	type CredentialAccess,
	createEnvironmentTokenInputSchema,
	generateUserIngestToken,
	hashToken,
	updateCredentialAccessInputSchema,
} from "@spantail/core";
import {
	createUserIngestToken,
	getUserById,
	getUserIngestTokenById,
	listNamedCredentialSelections,
	listUserIngestTokensForUser,
	revokeUserIngestToken,
	setDeviceAccess,
} from "@spantail/db";
import type { Context } from "hono";
import { Hono } from "hono";

import {
	accessOptionsFor,
	describeAccess,
	listAccessOptions,
	requireAccessWithinReach,
} from "../lib/credential-access";
import { AppError } from "../lib/errors";
import { requireInstanceAdmin } from "../lib/permissions";
import { validate } from "../lib/validate";
import { requireSession } from "../middleware/auth";
import type { AppEnv } from "../types";

type DeviceRow = Awaited<
	ReturnType<typeof listUserIngestTokensForUser>
>[number];

// Strips the secret hashes and owner id — only metadata leaves the server.
function toMeta(
	{
		tokenHash: _hash,
		apiTokenHash: _apiHash,
		userId: _user,
		access: _mode,
		...rest
	}: DeviceRow,
	access: CredentialAccess | null,
) {
	return { ...rest, access };
}

/**
 * Describes each signed-in machine's access for `owner`, within what they
 * can reach with the scopes approved for it. Null for an environment token.
 */
async function deviceAccessDescriber(
	c: Context<AppEnv>,
	owner: { id: string; isAdmin: boolean },
	rows: DeviceRow[],
): Promise<(row: DeviceRow) => Promise<CredentialAccess | null>> {
	const selections = await listNamedCredentialSelections(
		c.var.db,
		"device",
		rows.filter((row) => row.access === "selected").map((row) => row.id),
	);
	const optionsFor = accessOptionsFor(c.var.db, owner);
	return async (row) =>
		row.access && row.scopes
			? describeAccess(
					row.access,
					selections.get(row.id) ?? [],
					await optionsFor(row.scopes),
				)
			: null;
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
		return c.json({ ...toMeta({ ...row, sessionCount: 0 }, null), token }, 201);
	})
	// `includeRevoked=true` adds revoked tokens that still carry sessions, so a
	// lost machine's sessions can be found and deleted after its revoke.
	.get("/", async (c) => {
		const ownerUserId = c.req.query("ownerUserId");
		const options = {
			includeRevoked: c.req.query("includeRevoked") === "true",
		};
		let owner: { id: string; isAdmin: boolean };
		if (ownerUserId) {
			requireInstanceAdmin(c);
			const row = await getUserById(c.var.db, ownerUserId);
			owner = { id: ownerUserId, isAdmin: row?.isAdmin ?? false };
		} else {
			owner = requireSession(c).user;
		}
		const tokens = await listUserIngestTokensForUser(
			c.var.db,
			owner.id,
			options,
		);
		const describe = await deviceAccessDescriber(c, owner, tokens);
		return c.json(
			await Promise.all(
				tokens.map(async (row) => toMeta(row, await describe(row))),
			),
		);
	})
	// Changes what a signed-in machine's API credential reaches, within what
	// the user can reach with its scopes; the next request it makes follows
	// it. Its scopes are not changed here: the machine signs in again for that.
	.put("/:id/access", async (c) => {
		const { user } = requireSession(c);
		const { access } = validate(
			updateCredentialAccessInputSchema,
			await c.req.json(),
		);
		const device = await getUserIngestTokenById(c.var.db, c.req.param("id"));
		if (
			!device ||
			device.userId !== user.id ||
			device.revokedAt ||
			!device.scopes
		) {
			throw new AppError("not_found", "Signed-in device not found");
		}
		requireAccessWithinReach(
			await listAccessOptions(c.var.db, user, device.scopes),
			access,
		);
		if (!(await setDeviceAccess(c.var.db, user.id, device.id, access))) {
			throw new AppError("not_found", "Signed-in device not found");
		}
		return c.body(null, 204);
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
