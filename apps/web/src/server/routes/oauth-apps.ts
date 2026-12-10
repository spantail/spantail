import { DEVICE_CODE_GRANT_TYPE } from "@better-auth/oauth-provider";
import {
	type CreatedOAuthApp,
	createOAuthAppInputSchema,
	type OAuthApp,
	type OAuthAppSecret,
	type TokenScope,
	tokenScopeSchema,
} from "@spantail/core";
import {
	deleteOAuthApp,
	isOAuthApp,
	listOAuthApps,
	type OAuthAppRow,
	setOAuthAppResource,
} from "@spantail/db";
import { isAPIError } from "better-auth/api";
import type { Context } from "hono";
import { Hono } from "hono";

import { createAuth } from "../auth";
import { appBaseUrl } from "../lib/app-base-url";
import { AppError } from "../lib/errors";
import { apiResource } from "../lib/oauth-server";
import { validate } from "../lib/validate";
import { requireSession } from "../middleware/auth";
import type { AppEnv } from "../types";

/**
 * The OAuth apps an instance admin registers for the REST API (Settings →
 * System → OAuth apps). Instance admins only, in an interactive session: the
 * provider's client endpoints authorize by the signed-in person, and no token
 * registers an app.
 */
function requireAdminSession(c: Context<AppEnv>) {
	const auth = requireSession(c);
	if (!auth.user.isAdmin) {
		throw new AppError("forbidden", "Requires instance admin");
	}
	return auth;
}

/** The authorization server, for the provider's client operations. */
function authorizationServer(c: Context<AppEnv>) {
	return createAuth(
		c.env,
		c.var.db,
		c.executionCtx,
		undefined,
		undefined,
		appBaseUrl(c.env, c.req.raw),
	).api;
}

/** Turns the provider's refusal (a bad redirect URL, say) into a 400. */
async function provider<T>(call: () => Promise<T>): Promise<T> {
	try {
		return await call();
	} catch (error) {
		if (isAPIError(error) && error.statusCode < 500) {
			const body = error.body as { error_description?: string } | undefined;
			throw new AppError(
				"bad_request",
				body?.error_description ?? error.message,
			);
		}
		throw error;
	}
}

function toOAuthApp(row: OAuthAppRow): OAuthApp {
	return {
		clientId: row.clientId,
		name: row.name ?? row.clientId,
		kind: row.grantTypes.includes(DEVICE_CODE_GRANT_TYPE) ? "script" : "server",
		redirectUris: row.redirectUris,
		scopes: row.scopes.filter(
			(scope): scope is TokenScope => tokenScopeSchema.safeParse(scope).success,
		),
		createdAt: (row.createdAt ?? new Date(0)).toISOString(),
		approvalCount: row.approvalCount,
	};
}

export const oauthAppRoutes = new Hono<AppEnv>()
	.get("/", async (c) => {
		requireAdminSession(c);
		const apps = await listOAuthApps(c.var.db);
		return c.json(apps.map(toOAuthApp));
	})
	.post("/", async (c) => {
		requireAdminSession(c);
		const input = validate(createOAuthAppInputSchema, await c.req.json());
		// `offline_access` lets an app receive a refresh token; the other scopes
		// are the ones the admin allowed.
		const scope = [...input.scopes, "offline_access"].join(" ");
		const created = await provider(() =>
			authorizationServer(c).adminCreateOAuthClient({
				headers: c.req.raw.headers,
				body:
					input.kind === "server"
						? {
								client_name: input.name,
								scope,
								redirect_uris: input.redirectUris,
								token_endpoint_auth_method: "client_secret_basic",
								grant_types: ["authorization_code", "refresh_token"],
								response_types: ["code"],
								application_type: "web",
								require_pkce: true,
							}
						: {
								client_name: input.name,
								scope,
								token_endpoint_auth_method: "none",
								grant_types: [DEVICE_CODE_GRANT_TYPE, "refresh_token"],
							},
			}),
		);
		try {
			await setOAuthAppResource(
				c.var.db,
				created.client_id,
				apiResource(appBaseUrl(c.env, c.req.raw)),
			);
		} catch (error) {
			// Never leave an app bound to the wrong resource.
			await deleteOAuthApp(c.var.db, created.client_id);
			throw error;
		}
		const [row] = (await listOAuthApps(c.var.db)).filter(
			(app) => app.clientId === created.client_id,
		);
		if (!row) throw new Error("The registered app was not found");
		const body: CreatedOAuthApp = {
			...toOAuthApp(row),
			clientSecret: created.client_secret ?? null,
		};
		return c.json(body, 201);
	})
	// Issues a server app a new secret; the old one stops working at once.
	.post("/:clientId/secret", async (c) => {
		requireAdminSession(c);
		const clientId = c.req.param("clientId");
		if (!(await isOAuthApp(c.var.db, clientId))) {
			throw new AppError("not_found", "OAuth app not found");
		}
		const rotated = await provider(() =>
			authorizationServer(c).rotateClientSecret({
				headers: c.req.raw.headers,
				body: { client_id: clientId },
			}),
		);
		if (!rotated.client_secret) {
			throw new AppError("bad_request", "This app has no secret");
		}
		const body: OAuthAppSecret = { clientSecret: rotated.client_secret };
		return c.json(body);
	})
	// Deleting an app revokes every approval of it and every token issued to
	// it, at once.
	.delete("/:clientId", async (c) => {
		requireAdminSession(c);
		const deleted = await deleteOAuthApp(c.var.db, c.req.param("clientId"));
		if (!deleted) throw new AppError("not_found", "OAuth app not found");
		return c.body(null, 204);
	});
