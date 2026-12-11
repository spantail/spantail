import {
	type ConnectedApp,
	oauthClientHost,
	type TokenScope,
	tokenScopeSchema,
	updateCredentialAccessInputSchema,
} from "@spantail/core";
import {
	listNamedCredentialSelections,
	listOAuthGrantsForUser,
	revokeOAuthGrant,
	setConsentAccess,
} from "@spantail/db";
import { Hono } from "hono";

import {
	accessOptionsFor,
	describeAccess,
	listAccessOptions,
	requireAccessWithinReach,
} from "../lib/credential-access";
import { AppError } from "../lib/errors";
import { validate } from "../lib/validate";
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
		const selections = await listNamedCredentialSelections(
			c.var.db,
			"consent",
			grants.filter((g) => g.access === "selected").map((g) => g.id),
		);
		const optionsFor = accessOptionsFor(c.var.db, user);
		const apps: ConnectedApp[] = [];
		for (const grant of grants) {
			const scopes = grant.scopes.filter(
				(scope): scope is TokenScope =>
					tokenScopeSchema.safeParse(scope).success,
			);
			apps.push({
				id: grant.id,
				clientId: grant.clientId,
				name: grant.clientName,
				clientHost: oauthClientHost(grant.clientId),
				scopes,
				access: describeAccess(
					grant.access,
					selections.get(grant.id) ?? [],
					await optionsFor(scopes),
				),
				createdAt: (grant.createdAt ?? new Date(0)).toISOString(),
				lastUsedAt: grant.lastUsedAt?.toISOString() ?? null,
			});
		}
		return c.json(apps);
	})
	// Changes what an approved client reaches, within what the user can reach
	// with the scopes they granted it; its next request follows it, without
	// a new token. Its scopes are not changed here: the client asks again.
	.put("/:id/access", async (c) => {
		const { user } = requireSession(c);
		const { access } = validate(
			updateCredentialAccessInputSchema,
			await c.req.json(),
		);
		const grant = (await listOAuthGrantsForUser(c.var.db, user.id)).find(
			(g) => g.id === c.req.param("id"),
		);
		if (!grant) throw new AppError("not_found", "Connected app not found");
		const scopes = grant.scopes.filter(
			(scope): scope is TokenScope => tokenScopeSchema.safeParse(scope).success,
		);
		requireAccessWithinReach(
			await listAccessOptions(c.var.db, user, scopes),
			access,
		);
		if (!(await setConsentAccess(c.var.db, user.id, grant.id, access))) {
			throw new AppError("not_found", "Connected app not found");
		}
		return c.body(null, 204);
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
