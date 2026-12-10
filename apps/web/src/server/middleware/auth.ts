import {
	AAT_PREFIX,
	DAT_PREFIX,
	DEVICE_API_SCOPES,
	hashPat,
	hashToken,
	isDeviceApiTokenFormat,
	isPatFormat,
	isUserIngestTokenFormat,
	PAT_PREFIX,
	type TokenScope,
	UIT_PREFIX,
} from "@spantail/core";
import {
	findApiTokenByHash,
	findUserIngestTokenByApiTokenHash,
	findUserIngestTokenByHash,
	getUserById,
	touchApiToken,
	touchUserIngestToken,
} from "@spantail/db";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";

import { createAuth } from "../auth";
import { resolveAvatarUrl } from "../lib/avatar";
import { AppError } from "../lib/errors";
import { retiredV1Agents } from "../lib/retired";
import type {
	AppEnv,
	AuthContext,
	IngestAuthContext,
	UserAuthContext,
} from "../types";

const LAST_USED_THROTTLE_MS = 5 * 60 * 1000;

/**
 * Resolves the caller into c.var.auth: a Bearer PAT when the Authorization
 * header is present (invalid tokens fail with 401), otherwise the Better Auth
 * session cookie, otherwise anonymous.
 */
export const loadAuth = createMiddleware<AppEnv>(async (c, next) => {
	const header = c.req.header("authorization");
	if (header?.startsWith("Bearer ")) {
		const token = header.slice("Bearer ".length);
		// The V1 plugin's agent access token: tell it why, not just 401.
		if (token.startsWith(AAT_PREFIX)) retiredV1Agents();
		c.set(
			"auth",
			token.startsWith(UIT_PREFIX)
				? await resolveUserIngestToken(c, token)
				: token.startsWith(DAT_PREFIX)
					? await resolveDeviceApiToken(c, token)
					: await resolvePat(c, token),
		);
		await next();
		return;
	}

	const auth = createAuth(c.env, c.var.db);
	const session = await auth.api.getSession({ headers: c.req.raw.headers });
	// A disabled account is locked out immediately: ignore its still-valid
	// session so every authenticated route sees an anonymous caller (401).
	if (session && !session.user.disabled) {
		const {
			id,
			name,
			email,
			isAdmin,
			canManageTemplates,
			image,
			timezone,
			recordAgentSessionTitles,
		} = session.user;
		c.set("auth", {
			user: {
				id,
				name,
				email,
				isAdmin: isAdmin ?? false,
				canManageTemplates: canManageTemplates ?? false,
				imageUrl: resolveAvatarUrl(id, image),
				timezone: timezone ?? null,
				recordAgentSessionTitles: recordAgentSessionTitles ?? true,
			},
			via: "session",
		});
	}
	await next();
});

async function resolvePat(
	c: Context<AppEnv>,
	token: string,
): Promise<AuthContext> {
	if (!token.startsWith(PAT_PREFIX) || !isPatFormat(token)) {
		throw new AppError("unauthorized", "Invalid API token");
	}
	const row = await findApiTokenByHash(c.var.db, await hashPat(token));
	if (!row) throw new AppError("unauthorized", "Invalid API token");
	if (row.expiresAt && row.expiresAt.getTime() < Date.now()) {
		throw new AppError("unauthorized", "API token has expired");
	}
	const user = await getUserById(c.var.db, row.userId);
	if (!user) throw new AppError("unauthorized", "Invalid API token");
	// Disabled accounts are locked out immediately, including their API tokens.
	if (user.disabled)
		throw new AppError("unauthorized", "This account is disabled");

	const lastUsed = row.lastUsedAt?.getTime() ?? 0;
	if (Date.now() - lastUsed > LAST_USED_THROTTLE_MS) {
		c.executionCtx.waitUntil(touchApiToken(c.var.db, row.id));
	}

	return {
		user: {
			id: user.id,
			name: user.name,
			email: user.email,
			isAdmin: user.isAdmin ?? false,
			canManageTemplates: user.canManageTemplates ?? false,
			imageUrl: resolveAvatarUrl(user.id, user.image),
			timezone: user.timezone ?? null,
			recordAgentSessionTitles: user.recordAgentSessionTitles,
		},
		via: "pat",
		scopes: row.scopes,
		tokenId: row.id,
	};
}

/**
 * Resolves a user ingest token into a write-only context for the token's
 * user. The user must still be a live, enabled account; a revoked or expired
 * token is rejected at once.
 */
async function resolveUserIngestToken(
	c: Context<AppEnv>,
	token: string,
): Promise<AuthContext> {
	if (!isUserIngestTokenFormat(token)) {
		throw new AppError("unauthorized", "Invalid ingest token");
	}
	const row = await findUserIngestTokenByHash(c.var.db, await hashToken(token));
	if (!row || row.revokedAt) {
		throw new AppError("unauthorized", "Invalid ingest token");
	}
	// An expired environment token is rejected like a revoked one.
	if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) {
		throw new AppError("unauthorized", "Ingest token has expired");
	}
	const user = await getUserById(c.var.db, row.userId);
	if (!user) throw new AppError("unauthorized", "Invalid ingest token");
	if (user.disabled) {
		throw new AppError("unauthorized", "This account is disabled");
	}

	const lastUsed = row.lastUsedAt?.getTime() ?? 0;
	if (Date.now() - lastUsed > LAST_USED_THROTTLE_MS) {
		c.executionCtx.waitUntil(touchUserIngestToken(c.var.db, row.id));
	}

	return {
		via: "ingest",
		userId: user.id,
		tokenId: row.id,
		recordAgentSessionTitles: user.recordAgentSessionTitles,
	};
}

/**
 * Resolves a signed-in device's API token into its user, with the device's
 * fixed scopes. The device must not be revoked, and its user must still be a
 * live, enabled account: revoking the device or disabling the user stops this
 * token together with the device's ingest token.
 */
async function resolveDeviceApiToken(
	c: Context<AppEnv>,
	token: string,
): Promise<AuthContext> {
	if (!isDeviceApiTokenFormat(token)) {
		throw new AppError("unauthorized", "Invalid API token");
	}
	const row = await findUserIngestTokenByApiTokenHash(
		c.var.db,
		await hashToken(token),
	);
	if (!row || row.revokedAt) {
		throw new AppError("unauthorized", "Invalid API token");
	}
	const user = await getUserById(c.var.db, row.userId);
	if (!user) throw new AppError("unauthorized", "Invalid API token");
	if (user.disabled) {
		throw new AppError("unauthorized", "This account is disabled");
	}

	const lastUsed = row.lastUsedAt?.getTime() ?? 0;
	if (Date.now() - lastUsed > LAST_USED_THROTTLE_MS) {
		c.executionCtx.waitUntil(touchUserIngestToken(c.var.db, row.id));
	}

	return {
		user: {
			id: user.id,
			name: user.name,
			email: user.email,
			isAdmin: user.isAdmin ?? false,
			canManageTemplates: user.canManageTemplates ?? false,
			imageUrl: resolveAvatarUrl(user.id, user.image),
			timezone: user.timezone ?? null,
			recordAgentSessionTitles: user.recordAgentSessionTitles,
		},
		via: "device",
		scopes: [...DEVICE_API_SCOPES],
		tokenId: row.id,
	};
}

/**
 * Returns the authenticated user context or throws a structured 401. Ingest
 * credentials are rejected here: they may only ingest (requireIngestAuth), never act as a user on session/PAT routes.
 */
export function requireAuth(c: Context<AppEnv>): UserAuthContext {
	const auth = c.var.auth;
	if (!auth) throw new AppError("unauthorized", "Authentication required");
	if (auth.via === "ingest") {
		throw new AppError("forbidden", "Ingest tokens can only send activity");
	}
	return auth;
}

/**
 * Like requireAuth, but token callers (PAT or device) must also hold the given
 * scope. Sessions are not scope-restricted.
 */
export function requireScope(
	c: Context<AppEnv>,
	scope: TokenScope,
): UserAuthContext {
	const auth = requireAuth(c);
	if (auth.via !== "session" && !auth.scopes.includes(scope)) {
		throw new AppError(
			"insufficient_scope",
			`This operation requires the "${scope}" scope`,
		);
	}
	return auth;
}

/**
 * Requires a valid user ingest token. A request without one stores nothing:
 * the activity it carries always belongs to the token's user, never to a
 * value the client claims.
 */
export function requireIngestAuth(c: Context<AppEnv>): IngestAuthContext {
	const auth = c.var.auth;
	if (auth?.via !== "ingest") {
		throw new AppError("unauthorized", "Ingest token required");
	}
	return auth;
}

/**
 * Restricts an endpoint to interactive sessions (managing credentials and
 * devices, approving a sign-in): no token, a device's included, reaches it.
 */
export function requireSession(c: Context<AppEnv>): UserAuthContext {
	const auth = requireAuth(c);
	if (auth.via !== "session") {
		throw new AppError("forbidden", "API tokens cannot manage credentials");
	}
	return auth;
}
