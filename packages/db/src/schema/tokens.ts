import {
	CREDENTIAL_ACCESS_MODES,
	type CredentialAccessInput,
	INGEST_TOKEN_KINDS,
	type TokenScope,
} from "@spantail/core";
import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { user } from "./auth";

/**
 * A signed-in device: one row per sign-in, or per environment token
 * the user issues in Settings for an environment where nobody can sign in
 * (CI). Each holds a write-only ingest token, which every agent sends its
 * activity with (that activity always belongs to the row's user); a signed-in
 * device also holds an API token its CLI uses. Revoking sets revokedAt, which
 * stops both credentials at once, and keeps the row, so what the device sent
 * stays attributable to it.
 */
export const userIngestTokens = sqliteTable(
	"user_ingest_tokens",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		// What the token was issued for: a signed-in device, or an environment.
		kind: text("kind", { enum: INGEST_TOKEN_KINDS })
			.notNull()
			.default("machine"),
		// The device the token was issued for, as the connecting client names
		// it, or the label the user gave an environment token.
		machineName: text("machine_name").notNull(),
		// SHA-256 hex digest of the ingest token; the plaintext is shown once
		// and never stored.
		tokenHash: text("token_hash").notNull().unique(),
		// SHA-256 hex digest of a signed-in device's API token (the CLI's
		// credential); null for an environment token, which only sends.
		apiTokenHash: text("api_token_hash").unique(),
		// A signed-in device's API credential: the scopes allowed for it, and
		// whether it reaches everything its user can (`all`) or only its
		// selection (`device_access`). Null for an environment token.
		scopes: text("scopes", { mode: "json" }).$type<TokenScope[]>(),
		access: text("access", { enum: CREDENTIAL_ACCESS_MODES }),
		// The last use of either credential.
		lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }),
		// Set when the user revokes the device; both credentials are rejected.
		revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
		// When an environment token stops working, like a revoke; null: never.
		expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
		createdAt: integer("created_at", { mode: "timestamp_ms" })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.notNull(),
	},
	(table) => [index("user_ingest_tokens_user_idx").on(table.userId)],
);

/**
 * A pending request to sign in on a device (device authorization). The client
 * holds the device code and polls with it; the user allows it by its user code
 * in the browser. The token itself is minted only when the allowed request is
 * polled, so no plaintext token is ever stored. Rows are short-lived.
 */
export const connectRequests = sqliteTable(
	"connect_requests",
	{
		id: text("id").primaryKey(),
		// SHA-256 hex digest of the device code.
		deviceCodeHash: text("device_code_hash").notNull().unique(),
		userCode: text("user_code").notNull().unique(),
		machineName: text("machine_name").notNull(),
		status: text("status", { enum: ["pending", "approved", "denied"] })
			.notNull()
			.default("pending"),
		// The token the client presented when starting (it is reconnecting):
		// revoked when the new token is issued, if the user who allows it owns it.
		replacesTokenId: text("replaces_token_id").references(
			() => userIngestTokens.id,
			{ onDelete: "cascade" },
		),
		// The user who allowed it.
		userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
		// What the user allowed for the device's API credential; set
		// then and carried to the device when it polls.
		scopes: text("scopes", { mode: "json" }).$type<TokenScope[]>(),
		access: text("access", { mode: "json" }).$type<CredentialAccessInput>(),
		expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
		createdAt: integer("created_at", { mode: "timestamp_ms" })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.notNull(),
	},
	(table) => [index("connect_requests_expires_idx").on(table.expiresAt)],
);
