import {
	AAT_PREFIX,
	DAT_PREFIX,
	hashToken,
	isDeviceApiTokenFormat,
	isUserIngestTokenFormat,
	OAT_PREFIX,
	type TokenScope,
	tokenScopeSchema,
	UIT_PREFIX,
} from "@spantail/core";
import {
	type CredentialSelectionRef,
	findOAuthAccessTokenGrant,
	findUserIngestTokenByApiTokenHash,
	findUserIngestTokenByHash,
	getUserById,
	listCredentialSelection,
	touchOAuthGrant,
	touchUserIngestToken,
	type UserRow,
} from "@spantail/db";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";

import { createAuth } from "../auth";
import { appBaseUrl } from "../lib/app-base-url";
import { resolveAvatarUrl } from "../lib/avatar";
import { AppError } from "../lib/errors";
import { isMcpLoopback } from "../lib/mcp-loopback";
import { apiResource, mcpResource } from "../lib/oauth-server";
import { retiredV1Agents } from "../lib/retired";
import type {
	AppEnv,
	AuthContext,
	CredentialAccessScope,
	IngestAuthContext,
	UserAuthContext,
} from "../types";

const LAST_USED_THROTTLE_MS = 5 * 60 * 1000;

/**
 * Resolves the caller into c.var.auth: a Bearer token when the Authorization
 * header is present (invalid tokens fail with 401), otherwise the Better Auth
 * session cookie, otherwise anonymous.
 *
 * An OAuth access token must be bound to the resource it arrives at: `/mcp`'s
 * on the requests `/mcp` makes in-process for its tool calls, the API's own
 * otherwise.
 */
export const loadAuth = createMiddleware<AppEnv>(async (c, next) => {
	const header = c.req.header("authorization");
	if (header?.startsWith("Bearer ")) {
		const baseUrl = appBaseUrl(c.env, c.req.raw);
		const resource = isMcpLoopback(c.req.raw)
			? mcpResource(baseUrl)
			: apiResource(baseUrl);
		c.set(
			"auth",
			await resolveBearerToken(c, header.slice("Bearer ".length), resource),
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

/**
 * The one credential check for a Bearer token, shared by the API and `/mcp`:
 * an ingest token, a signed-in device's API token, or an OAuth access token
 * (accepted only for `resource`). Anything else is an unknown credential: a
 * 401 AppError.
 */
export async function resolveBearerToken(
	c: Context<AppEnv>,
	token: string,
	resource: string,
): Promise<AuthContext> {
	// The V1 plugin's agent access token: tell it why, not just 401.
	if (token.startsWith(AAT_PREFIX)) retiredV1Agents();
	if (token.startsWith(UIT_PREFIX)) return resolveUserIngestToken(c, token);
	if (token.startsWith(DAT_PREFIX)) return resolveDeviceApiToken(c, token);
	if (token.startsWith(OAT_PREFIX)) {
		return resolveOAuthAccessToken(c, token, resource);
	}
	throw new AppError("unauthorized", "Invalid token");
}

/**
 * Loads what a token's grant reaches: everything, or its selection rows by
 * workspace. Read on every request, so a change in Settings applies to the
 * next one.
 */
async function loadCredentialAccess(
	c: Context<AppEnv>,
	mode: "all" | "selected" | null,
	ref: CredentialSelectionRef,
): Promise<CredentialAccessScope> {
	if (mode === "all") return { mode: "all" };
	const workspaces = new Map<string, Set<string> | null>();
	for (const entry of await listCredentialSelection(c.var.db, ref)) {
		if (entry.projectId === null) {
			workspaces.set(entry.workspaceId, null);
			continue;
		}
		const projects = workspaces.get(entry.workspaceId);
		if (projects === null) continue;
		workspaces.set(
			entry.workspaceId,
			new Set([...(projects ?? []), entry.projectId]),
		);
	}
	return { mode: "selected", ref, workspaces };
}

function toAuthUser(user: UserRow): UserAuthContext["user"] {
	return {
		id: user.id,
		name: user.name,
		email: user.email,
		isAdmin: user.isAdmin ?? false,
		canManageTemplates: user.canManageTemplates ?? false,
		imageUrl: resolveAvatarUrl(user.id, user.image),
		timezone: user.timezone ?? null,
		recordAgentSessionTitles: user.recordAgentSessionTitles,
	};
}

/**
 * Resolves an OAuth access token. It is accepted only while it is unexpired,
 * bound to `resource`, its client is enabled, the user's grant to that client
 * still exists, and the user is enabled — so revoking the grant or disabling
 * the user stops the client at once, not when the token expires. Its scopes
 * are those the token and the grant both carry: allowing it again with fewer
 * scopes narrows tokens already issued. Its access is the grant's.
 */
async function resolveOAuthAccessToken(
	c: Context<AppEnv>,
	token: string,
	resource: string,
): Promise<AuthContext> {
	const invalid = () => new AppError("unauthorized", "Invalid access token");
	const row = await findOAuthAccessTokenGrant(
		c.var.db,
		await hashToken(token.slice(OAT_PREFIX.length)),
	);
	if (!row || row.revoked || !row.userId || !row.grant || row.clientDisabled) {
		throw invalid();
	}
	if (!row.expiresAt || row.expiresAt.getTime() <= Date.now()) {
		throw new AppError("unauthorized", "Access token has expired");
	}
	if (!row.resources.includes(resource)) {
		throw new AppError(
			"unauthorized",
			"This access token was not issued for this resource",
		);
	}
	const user = await getUserById(c.var.db, row.userId);
	if (!user) throw invalid();
	if (user.disabled) {
		throw new AppError("unauthorized", "This account is disabled");
	}

	const grant = row.grant;
	const lastUsed = grant.lastUsedAt?.getTime() ?? 0;
	if (Date.now() - lastUsed > LAST_USED_THROTTLE_MS) {
		c.executionCtx.waitUntil(touchOAuthGrant(c.var.db, grant.id));
	}

	const scopes = row.scopes.filter(
		(scope): scope is TokenScope =>
			tokenScopeSchema.safeParse(scope).success && grant.scopes.includes(scope),
	);
	return {
		user: toAuthUser(user),
		via: "oauth",
		scopes,
		access: await loadCredentialAccess(c, grant.access, {
			holder: "consent",
			id: grant.id,
		}),
		tokenId: row.tokenId,
		clientId: row.clientId,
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
 * Resolves a signed-in device's API token into its user, with the scopes and
 * access allowed for the device. The device must not be revoked, and its user must still be a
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
		user: toAuthUser(user),
		via: "device",
		scopes: (row.scopes ?? []).filter(
			(scope) => tokenScopeSchema.safeParse(scope).success,
		),
		access: await loadCredentialAccess(c, row.access, {
			holder: "device",
			id: row.id,
		}),
		tokenId: row.id,
	};
}

/**
 * Returns the authenticated user context or throws a structured 401. Ingest
 * credentials are rejected here: they may only ingest (requireIngestAuth), never act as a user on session or token routes.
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
 * Like requireAuth, but token callers (a device or an OAuth access token)
 * must also hold the given scope. Sessions are not scope-restricted.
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
 * devices, allowing a sign-in): no token, a device's included, reaches it.
 */
export function requireSession(c: Context<AppEnv>): UserAuthContext {
	const auth = requireAuth(c);
	if (auth.via !== "session") {
		throw new AppError("forbidden", "This requires a signed-in web session");
	}
	return auth;
}
