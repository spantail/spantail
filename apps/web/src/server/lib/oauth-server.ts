import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import type { ClientMetadataResourceFetch } from "@better-auth/oauth-provider";
import { hashToken, OAT_PREFIX, ORT_PREFIX } from "@spantail/core";

/**
 * Spantail's OAuth authorization server: Better Auth's OAuth provider,
 * configured for MCP. MCP clients identify themselves with a Client ID Metadata
 * Document; nothing is registered in advance and dynamic client registration
 * stays off.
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

/** The MCP endpoint's resource identifier (RFC 8707): tokens are bound to it. */
export function mcpResource(baseUrl: string): string {
	return `${baseUrl}/mcp`;
}

/**
 * The REST API's resource identifier. Nothing issues tokens for it yet; it is
 * what a token must be bound to when it arrives on `/api/v2` directly, so a
 * token issued for `/mcp` is refused there.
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
export function oauthServerPlugins(baseUrl: string) {
	return [
		mcp({
			resource: mcpResource(baseUrl),
			loginPage: LOGIN_PAGE,
			consentPage: CONSENT_PAGE,
			scopes: OAUTH_SCOPES,
			clientRegistrationDefaultScopes: DEFAULT_CLIENT_SCOPES,
			clientRegistrationAllowedScopes: ["admin"],
			// Opaque tokens, checked against their grant on every request.
			disableJwtPlugin: true,
			accessTokenExpiresIn: ACCESS_TOKEN_TTL_SECONDS,
			refreshTokenExpiresIn: REFRESH_TOKEN_TTL_SECONDS,
			// Only the OAuth flows MCP uses; no machine-to-machine grant.
			grantTypes: ["authorization_code", "refresh_token"],
			prefix: { opaqueAccessToken: OAT_PREFIX, refreshToken: ORT_PREFIX },
			// The same digest as every other Spantail token, so the API's own
			// check can find an access token by its hash.
			storeTokens: { hash: (token) => hashToken(token) },
		}),
		cimd({ fetchClientMetadataResource }),
	];
}
