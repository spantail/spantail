import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import {
	type ClientMetadataResourceFetch,
	DEVICE_CODE_GRANT_TYPE,
	oauthDeviceAuthorization,
} from "@better-auth/oauth-provider";
import {
	type CredentialAccessInput,
	credentialAccessInputSchema,
	hashToken,
	OAT_PREFIX,
	OCS_PREFIX,
	ORT_PREFIX,
	type TokenScope,
	tokenScopeSchema,
} from "@spantail/core";
import {
	consentAccessWrites,
	type Database,
	findConsentAccess,
	findDeviceAuthorizationByUserCode,
	isOAuthApp,
	OAUTH_APP_REFERENCE,
	recordDeviceApproval,
} from "@spantail/db";
import type { BetterAuthPlugin } from "better-auth";
import {
	APIError,
	createAuthMiddleware,
	getSessionFromCtx,
} from "better-auth/api";

import {
	listAccessOptions,
	requireAccessWithinReach,
} from "./credential-access";
import { AppError } from "./errors";

/**
 * Spantail's OAuth authorization server: Better Auth's OAuth provider,
 * configured for MCP. MCP clients identify themselves with a Client ID Metadata
 * Document; dynamic client registration stays off. The other clients are the
 * OAuth apps an instance admin registers for the REST API (routes/oauth-apps.ts):
 * server apps (authorization code + PKCE) and script apps (the device
 * authorization grant).
 *
 * Access tokens are opaque (only their hash is stored), so every request looks
 * its token up and checks the grant behind it (middleware/auth.ts): revoking a
 * client or disabling its user stops it at once.
 */

/**
 * The scopes a client may ask for. `read` / `write` / `admin` are the scopes
 * every API endpoint already requires (`requireScope`); `offline_access` lets
 * a client receive a refresh token. The scopes never widen the user's own
 * permissions.
 */
const OAUTH_SCOPES = ["read", "write", "admin", "offline_access"];

/**
 * What an MCP client gets when it asks for no scope. `admin` is never granted
 * by default: a client must ask for it, and the consent screen leaves it
 * unticked.
 */
const DEFAULT_CLIENT_SCOPES = ["read", "write", "offline_access"];

/** The scopes `/mcp`'s challenge asks a client to request. */
export const MCP_CHALLENGE_SCOPES = ["read", "write"];

/** Access tokens live an hour; refresh tokens (with `offline_access`) 30 days. */
const ACCESS_TOKEN_TTL_SECONDS = 60 * 60;
const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;

/** The SPA pages the authorization request is sent to. */
const LOGIN_PAGE = "/login";
const CONSENT_PAGE = "/consent";
/** The SPA page where a person enters a script app's code and approves it. */
const DEVICE_VERIFICATION_PAGE = "/device";

/** The MCP endpoint's resource identifier (RFC 8707): tokens are bound to it. */
export function mcpResource(baseUrl: string): string {
	return `${baseUrl}/mcp`;
}

/**
 * The REST API's resource identifier: the OAuth apps' tokens are bound to it,
 * and a token arriving on `/api/v2` directly must be, so a token issued for
 * `/mcp` is refused there.
 */
export function apiResource(baseUrl: string): string {
	return `${baseUrl}/api/v2`;
}

/** The URL of `/mcp`'s protected-resource metadata (RFC 9728 path form). */
export function mcpResourceMetadataUrl(baseUrl: string): string {
	return `${baseUrl}/.well-known/oauth-protected-resource/mcp`;
}

/**
 * Fetches a client's metadata document on Workers. The CIMD plugin already
 * rejects non-public client_id hosts, limits the body size and the time, and
 * refuses redirects; this transport adds HTTPS-only, GET/HEAD-only, and never
 * follows a redirect. Workers cannot pin DNS, but their outbound fetch does not
 * reach private networks, which is what the pinning protects against.
 */
const fetchClientMetadataResource: ClientMetadataResourceFetch = async (
	input,
	init,
) => {
	// The plugin asks for `redirect: "error"`, which Workers do not support;
	// build the request without it and refuse a redirect below instead.
	const url = new URL(input instanceof Request ? input.url : input);
	const method = init?.method ?? "GET";
	if (url.protocol !== "https:") {
		throw new TypeError("Client metadata must be fetched over HTTPS");
	}
	if (method !== "GET" && method !== "HEAD") {
		throw new TypeError("Client metadata is fetched with GET or HEAD only");
	}
	const response = await fetch(url, {
		method,
		headers: init?.headers,
		signal: init?.signal,
		redirect: "manual",
	});
	if (response.status >= 300 && response.status < 400) {
		throw new TypeError("Client metadata must not redirect");
	}
	return response;
};

/** The Better Auth plugins that make up the authorization server. */
export function oauthServerPlugins(baseUrl: string, db: Database) {
	return [
		mcp({
			resource: mcpResource(baseUrl),
			// The REST API is a resource too, for the OAuth apps.
			resources: [apiResource(baseUrl)],
			loginPage: LOGIN_PAGE,
			consentPage: CONSENT_PAGE,
			scopes: OAUTH_SCOPES,
			clientRegistrationDefaultScopes: DEFAULT_CLIENT_SCOPES,
			clientRegistrationAllowedScopes: ["admin"],
			// Opaque tokens, checked against their grant on every request.
			disableJwtPlugin: true,
			accessTokenExpiresIn: ACCESS_TOKEN_TTL_SECONDS,
			refreshTokenExpiresIn: REFRESH_TOKEN_TTL_SECONDS,
			// The OAuth flows people sign in with; no machine-to-machine grant.
			grantTypes: [
				"authorization_code",
				"refresh_token",
				DEVICE_CODE_GRANT_TYPE,
			],
			prefix: {
				opaqueAccessToken: OAT_PREFIX,
				refreshToken: ORT_PREFIX,
				clientSecret: OCS_PREFIX,
			},
			// The same digest as every other Spantail token, so the API's own
			// check can find an access token by its hash.
			storeTokens: { hash: (token) => hashToken(token) },
			// A server app's secret (shown once) keeps the provider's default
			// storage, encrypted with the instance secret: without JWTs the
			// provider refuses hashed secrets.

			// Registered apps belong to the instance, and only an instance admin
			// manages them, through Spantail's own API (the provider's client
			// endpoints are not served; see index.ts).
			clientReference: () => OAUTH_APP_REFERENCE,
			clientPrivileges: ({ user }) => user?.isAdmin === true,
		}),
		cimd({ fetchClientMetadataResource }),
		// A code lives 10 minutes, like a machine sign-in request.
		oauthDeviceAuthorization({
			verificationUri: DEVICE_VERIFICATION_PAGE,
			expiresIn: "10m",
		}),
		oauthAppDeviceGrant(db),
		consentAccess(db),
	];
}

/**
 * Reads the access a person chose on the approval form (`access` in the
 * request body, beside the scopes) and requires it to stay within what they
 * can reach with the scopes they approve. Throws the OAuth error the
 * provider's endpoints answer with.
 */
async function approvedAccess(
	db: Database,
	user: { id: string; isAdmin?: boolean | null },
	body: { access?: unknown },
	scopes: string[],
): Promise<CredentialAccessInput> {
	const parsed = credentialAccessInputSchema.safeParse(body.access);
	if (!parsed.success) {
		throw new APIError("BAD_REQUEST", {
			error: "invalid_request",
			error_description: "Choose what the app may access",
		});
	}
	try {
		requireAccessWithinReach(
			await listAccessOptions(
				db,
				{ id: user.id, isAdmin: user.isAdmin === true },
				scopes.filter(
					(s): s is TokenScope => tokenScopeSchema.safeParse(s).success,
				),
			),
			parsed.data,
		);
	} catch (error) {
		if (!(error instanceof AppError)) throw error;
		throw new APIError("BAD_REQUEST", {
			error: "invalid_request",
			error_description: error.message,
		});
	}
	return parsed.data;
}

/** The consent endpoint's body, as the consent page sends it. */
type ConsentBody = {
	accept?: unknown;
	scope?: unknown;
	oauth_query?: unknown;
	access?: unknown;
};

/** The scopes a consent approves: those sent, or all the client asked for. */
function consentScopes(body: ConsentBody): string[] {
	if (typeof body.scope === "string") return body.scope.split(" ");
	const query =
		typeof body.oauth_query === "string"
			? new URLSearchParams(body.oauth_query)
			: null;
	return query?.get("scope")?.split(" ") ?? [];
}

/**
 * Records the access a person chose on the consent screen with their grant
 * (docs/permissions.md, Credentials). It is checked before the provider
 * stores the grant, and written onto the grant right after, before the
 * browser is sent back to the client with its code: until then the grant
 * reaches nothing (`oauth_consent.access` defaults to an empty selection).
 */
function consentAccess(db: Database) {
	const isConsent = (ctx: { path?: string }) => ctx.path === "/oauth2/consent";
	return {
		id: "spantail-consent-access",
		hooks: {
			before: [
				{
					matcher: isConsent,
					handler: createAuthMiddleware(async (ctx) => {
						const body = (ctx.body ?? {}) as ConsentBody;
						if (body.accept !== true) return;
						const session = await getSessionFromCtx(ctx);
						if (!session) return;
						await approvedAccess(db, session.user, body, consentScopes(body));
					}),
				},
			],
			after: [
				{
					matcher: isConsent,
					handler: createAuthMiddleware(async (ctx) => {
						const body = (ctx.body ?? {}) as ConsentBody;
						if (body.accept !== true) return;
						if (ctx.context.returned instanceof Error) return;
						const session = await getSessionFromCtx(ctx);
						const parsed = credentialAccessInputSchema.safeParse(body.access);
						const clientId =
							typeof body.oauth_query === "string"
								? new URLSearchParams(body.oauth_query).get("client_id")
								: null;
						if (!session || !parsed.success || !clientId) return;
						const grant = await findConsentAccess(
							db,
							clientId,
							session.user.id,
						);
						if (!grant) return;
						const [first, ...rest] = consentAccessWrites(
							db,
							grant.id,
							parsed.data,
						);
						await db.batch([first, ...rest]);
					}),
				},
			],
		},
	} satisfies BetterAuthPlugin;
}

/**
 * Spantail's rules for the device authorization grant:
 * - only a script app an instance admin registered may start one (an MCP
 *   client's metadata document could otherwise claim the grant);
 * - approving it is a consent: the person may approve fewer scopes than the
 *   app asked for and chooses its access, and their grant to the app is
 *   recorded before the authorization turns approved, so the app's tokens are accepted (and
 *   listed in Signed-in devices) like those of any approved client.
 */
function oauthAppDeviceGrant(db: Database) {
	return {
		id: "spantail-oauth-app-device-grant",
		hooks: {
			before: [
				{
					matcher: (ctx) => ctx.path === "/device/code",
					handler: createAuthMiddleware(async (ctx) => {
						const clientId = (ctx.body as { client_id?: unknown } | undefined)
							?.client_id;
						if (
							typeof clientId !== "string" ||
							!(await isOAuthApp(db, clientId))
						) {
							throw new APIError("BAD_REQUEST", {
								error: "invalid_client",
								error_description:
									"Only an app an instance admin registered may use the device authorization grant",
							});
						}
					}),
				},
				{
					matcher: (ctx) => ctx.path === "/device/approve",
					handler: createAuthMiddleware(async (ctx) => {
						const body = ctx.body as
							| { userCode?: unknown; scope?: unknown; access?: unknown }
							| undefined;
						const session = await getSessionFromCtx(ctx);
						if (!session || typeof body?.userCode !== "string") return;
						const authorization = await findDeviceAuthorizationByUserCode(
							db,
							body.userCode,
						);
						// Anything else is the endpoint's to refuse.
						if (
							!authorization?.oauthClientId ||
							authorization.status !== "pending" ||
							authorization.userId !== session.user.id ||
							authorization.expiresAt.getTime() < Date.now()
						) {
							return;
						}
						const approved =
							typeof body.scope === "string"
								? body.scope.split(" ").filter(Boolean)
								: authorization.scopes;
						if (
							approved.some((scope) => !authorization.scopes.includes(scope)) ||
							!approved.some(
								(scope) => tokenScopeSchema.safeParse(scope).success,
							)
						) {
							throw new APIError("BAD_REQUEST", {
								error: "invalid_scope",
								error_description:
									"Approve at least one of the scopes the app asked for, and no others",
							});
						}
						await recordDeviceApproval(db, {
							deviceAuthorizationId: authorization.id,
							clientId: authorization.oauthClientId,
							userId: session.user.id,
							scopes: approved,
							access: await approvedAccess(
								db,
								session.user,
								body ?? {},
								approved,
							),
						});
					}),
				},
			],
		},
	} satisfies BetterAuthPlugin;
}
