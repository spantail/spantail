import { CREDENTIAL_ACCESS_MODES } from "@spantail/core";
import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { session, user } from "./auth";

/**
 * The OAuth authorization server's tables, owned by Better Auth's OAuth
 * provider plugin (`@better-auth/oauth-provider`, configured for MCP through
 * `@better-auth/mcp`). The export names are the plugin's model names, which is
 * how the Drizzle adapter finds them; the columns mirror the plugin's schema.
 * Spantail reads them only to check an OAuth access token
 * (apps/web/src/server/middleware/auth.ts) and to list and revoke a person's
 * approved clients (Settings → Signed-in devices).
 *
 * The plugin stores array fields (`scopes`, `resources`, `redirectUris`, …)
 * as JSON text and `json` fields as JSON text; it reads and writes them itself.
 * Tokens are stored hashed (SHA-256 hex, the same digest as every other
 * Spantail token).
 */

const createdAt = () =>
	integer("created_at", { mode: "timestamp_ms" }).default(
		sql`(cast(unixepoch('subsecond') * 1000 as integer))`,
	);

/**
 * An OAuth client: an MCP client discovered from its Client ID Metadata
 * Document (`clientDiscoveryId` set, `clientId` is the document's URL), or an
 * app an instance admin registered for the REST API (`referenceId` is
 * `OAUTH_APP_REFERENCE`).
 */
export const oauthClient = sqliteTable(
	"oauth_client",
	{
		id: text("id").primaryKey(),
		clientId: text("client_id").notNull().unique(),
		clientSecret: text("client_secret"),
		clientDiscoveryId: text("client_discovery_id"),
		disabled: integer("disabled", { mode: "boolean" }).default(false),
		skipConsent: integer("skip_consent", { mode: "boolean" }),
		enableEndSession: integer("enable_end_session", { mode: "boolean" }),
		subjectType: text("subject_type"),
		scopes: text("scopes"),
		clientCredentialsScopes: text("client_credentials_scopes"),
		userId: text("user_id").references(() => user.id, {
			onDelete: "set null",
		}),
		createdAt: createdAt(),
		updatedAt: integer("updated_at", { mode: "timestamp_ms" }),
		name: text("name"),
		uri: text("uri"),
		icon: text("icon"),
		contacts: text("contacts"),
		tos: text("tos"),
		policy: text("policy"),
		softwareId: text("software_id"),
		softwareVersion: text("software_version"),
		softwareStatement: text("software_statement"),
		redirectUris: text("redirect_uris").notNull(),
		postLogoutRedirectUris: text("post_logout_redirect_uris"),
		backchannelLogoutUri: text("backchannel_logout_uri"),
		backchannelLogoutSessionRequired: integer(
			"backchannel_logout_session_required",
			{ mode: "boolean" },
		),
		tokenEndpointAuthMethod: text("token_endpoint_auth_method"),
		applicationType: text("application_type"),
		jwks: text("jwks"),
		jwksUri: text("jwks_uri"),
		grantTypes: text("grant_types"),
		responseTypes: text("response_types"),
		requirePKCE: integer("require_pkce", { mode: "boolean" }),
		dpopBoundAccessTokens: integer("dpop_bound_access_tokens", {
			mode: "boolean",
		}),
		referenceId: text("reference_id"),
		metadata: text("metadata"),
	},
	(table) => [index("oauth_client_user_idx").on(table.userId)],
);

/**
 * A protected resource the server issues tokens for (RFC 8707): the MCP
 * endpoint or the REST API. A token is bound to the resource it was issued
 * for.
 */
export const oauthResource = sqliteTable("oauth_resource", {
	id: text("id").primaryKey(),
	identifier: text("identifier").notNull().unique(),
	name: text("name").notNull(),
	accessTokenTtl: integer("access_token_ttl"),
	refreshTokenTtl: integer("refresh_token_ttl"),
	signingAlgorithm: text("signing_algorithm"),
	signingKeyId: text("signing_key_id"),
	allowedScopes: text("allowed_scopes"),
	customClaims: text("custom_claims"),
	dpopBoundAccessTokensRequired: integer("dpop_bound_access_tokens_required", {
		mode: "boolean",
	}),
	disabled: integer("disabled", { mode: "boolean" }),
	createdAt: createdAt(),
	updatedAt: integer("updated_at", { mode: "timestamp_ms" }),
	policyVersion: integer("policy_version"),
	metadata: text("metadata"),
});

/** Which resources a client may request tokens for. */
export const oauthClientResource = sqliteTable(
	"oauth_client_resource",
	{
		id: text("id").primaryKey(),
		clientId: text("client_id")
			.notNull()
			.references(() => oauthClient.clientId, { onDelete: "cascade" }),
		resourceId: text("resource_id")
			.notNull()
			.references(() => oauthResource.identifier, { onDelete: "cascade" }),
		metadata: text("metadata"),
		createdAt: createdAt(),
	},
	(table) => [
		index("oauth_client_resource_client_idx").on(table.clientId),
		index("oauth_client_resource_resource_idx").on(table.resourceId),
	],
);

/** A refresh token, issued when the client asked for `offline_access`. */
export const oauthRefreshToken = sqliteTable(
	"oauth_refresh_token",
	{
		id: text("id").primaryKey(),
		token: text("token").notNull().unique(),
		clientId: text("client_id")
			.notNull()
			.references(() => oauthClient.clientId, { onDelete: "cascade" }),
		sessionId: text("session_id").references(() => session.id, {
			onDelete: "set null",
		}),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		referenceId: text("reference_id"),
		authorizationCodeId: text("authorization_code_id"),
		resources: text("resources"),
		requestedUserInfoClaims: text("requested_user_info_claims"),
		expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
		createdAt: createdAt(),
		revoked: integer("revoked", { mode: "timestamp_ms" }),
		rotatedAt: integer("rotated_at", { mode: "timestamp_ms" }),
		rotationReplayResponse: text("rotation_replay_response"),
		rotationReplayExpiresAt: integer("rotation_replay_expires_at", {
			mode: "timestamp_ms",
		}),
		authTime: integer("auth_time", { mode: "timestamp_ms" }),
		confirmation: text("confirmation"),
		scopes: text("scopes").notNull(),
	},
	(table) => [
		index("oauth_refresh_token_client_idx").on(table.clientId),
		index("oauth_refresh_token_session_idx").on(table.sessionId),
		index("oauth_refresh_token_user_idx").on(table.userId),
		index("oauth_refresh_token_code_idx").on(table.authorizationCodeId),
	],
);

/** An opaque access token; only its hash is stored. */
export const oauthAccessToken = sqliteTable(
	"oauth_access_token",
	{
		id: text("id").primaryKey(),
		token: text("token").unique(),
		clientId: text("client_id")
			.notNull()
			.references(() => oauthClient.clientId, { onDelete: "cascade" }),
		sessionId: text("session_id").references(() => session.id, {
			onDelete: "set null",
		}),
		userId: text("user_id").references(() => user.id, {
			onDelete: "cascade",
		}),
		referenceId: text("reference_id"),
		authorizationCodeId: text("authorization_code_id"),
		resources: text("resources"),
		requestedUserInfoClaims: text("requested_user_info_claims"),
		refreshId: text("refresh_id").references(() => oauthRefreshToken.id, {
			onDelete: "cascade",
		}),
		expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
		createdAt: createdAt(),
		revoked: integer("revoked", { mode: "timestamp_ms" }),
		confirmation: text("confirmation"),
		scopes: text("scopes").notNull(),
	},
	(table) => [
		index("oauth_access_token_client_idx").on(table.clientId),
		index("oauth_access_token_session_idx").on(table.sessionId),
		index("oauth_access_token_user_idx").on(table.userId),
		index("oauth_access_token_code_idx").on(table.authorizationCodeId),
		index("oauth_access_token_refresh_idx").on(table.refreshId),
	],
);

/**
 * A person's grant to a client: the scopes they approved on the consent
 * screen. A token is accepted only while its grant exists, so deleting the
 * grant (revoking it in Signed-in devices) stops the client at once.
 */
export const oauthConsent = sqliteTable(
	"oauth_consent",
	{
		id: text("id").primaryKey(),
		clientId: text("client_id")
			.notNull()
			.references(() => oauthClient.clientId, { onDelete: "cascade" }),
		userId: text("user_id").references(() => user.id, {
			onDelete: "cascade",
		}),
		referenceId: text("reference_id"),
		resources: text("resources"),
		requestedUserInfoClaims: text("requested_user_info_claims"),
		scopes: text("scopes").notNull(),
		createdAt: createdAt(),
		updatedAt: integer("updated_at", { mode: "timestamp_ms" }),
		// Spantail's own column, outside the plugin's schema: when a token issued
		// under this grant was last accepted, shown in Signed-in devices.
		lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }),
		// Spantail's own column: whether the grant reaches everything its person
		// can (`all`) or only its selection (`oauth_consent_access`). The plugin
		// inserts a grant without it, so it defaults to `selected` with nothing
		// selected — reaching nothing — until the person's choice is recorded
		// (apps/web/src/server/lib/oauth-server.ts): a grant is never wider than
		// what they approved.
		access: text("access", { enum: CREDENTIAL_ACCESS_MODES })
			.notNull()
			.default("selected"),
	},
	(table) => [
		index("oauth_consent_client_idx").on(table.clientId),
		index("oauth_consent_user_idx").on(table.userId),
	],
);

/** Replay protection for `private_key_jwt` client assertions. */
export const oauthClientAssertion = sqliteTable("oauth_client_assertion", {
	id: text("id").primaryKey(),
	expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
});

/**
 * A device authorization (RFC 8628), owned by Better Auth's device
 * authorization plugin through the OAuth provider (`oauthDeviceAuthorization`):
 * a script app an instance admin registered asks for one, the person enters
 * its user code on the verification page and approves it, and the app
 * exchanges the device code for tokens. Codes are short-lived.
 */
export const deviceCode = sqliteTable(
	"device_code",
	{
		id: text("id").primaryKey(),
		deviceCode: text("device_code").notNull().unique(),
		userCode: text("user_code").notNull().unique(),
		userId: text("user_id").references(() => user.id, {
			onDelete: "cascade",
		}),
		expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
		status: text("status").notNull(),
		lastPolledAt: integer("last_polled_at", { mode: "timestamp_ms" }),
		pollingInterval: integer("polling_interval"),
		clientId: text("client_id"),
		scope: text("scope"),
		// The OAuth provider's fields: the requesting client and the resources
		// the tokens will be bound to.
		oauthClientId: text("oauth_client_id").references(
			() => oauthClient.clientId,
			{ onDelete: "cascade" },
		),
		resources: text("resources"),
	},
	(table) => [index("device_code_oauth_client_idx").on(table.oauthClientId)],
);
