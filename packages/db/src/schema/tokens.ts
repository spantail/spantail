import { INGEST_TOKEN_KINDS } from "@spantail/core";
import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { user } from "./auth";

export const apiTokens = sqliteTable(
	"api_tokens",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		// SHA-256 hex digest; the plaintext token is shown once and never stored.
		tokenHash: text("token_hash").notNull().unique(),
		scopes: text("scopes", { mode: "json" })
			.$type<Array<"read" | "write" | "admin">>()
			.notNull(),
		lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }),
		expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
		createdAt: integer("created_at", { mode: "timestamp_ms" })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.notNull(),
	},
	(table) => [index("api_tokens_user_idx").on(table.userId)],
);

/**
 * A signed-in device: one row per machine sign-in, or per environment token
 * the user issues in Settings for an environment where nobody can sign in
 * (CI). Each holds a write-only ingest token, which every agent sends its
 * activity with (that activity always belongs to the row's user); a signed-in
 * machine also holds an API token its CLI uses. Revoking sets revokedAt, which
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
		// What the token was issued for: a signed-in machine, or an environment.
		kind: text("kind", { enum: INGEST_TOKEN_KINDS })
			.notNull()
			.default("machine"),
		// The machine the token was issued for, as the connecting client names
		// it, or the label the user gave an environment token.
		machineName: text("machine_name").notNull(),
		// SHA-256 hex digest of the ingest token; the plaintext is shown once
		// and never stored.
		tokenHash: text("token_hash").notNull().unique(),
		// SHA-256 hex digest of a signed-in machine's API token (the CLI's
		// credential); null for an environment token, which only sends.
		apiTokenHash: text("api_token_hash").unique(),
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
 * A pending request to connect a machine (device authorization). The client
 * holds the device code and polls with it; the user approves the user code in
 * the browser. The token itself is minted only when the approved request is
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
		// revoked when the new token is issued, if the approving user owns it.
		replacesTokenId: text("replaces_token_id").references(
			() => userIngestTokens.id,
			{ onDelete: "cascade" },
		),
		// The approving user; set on approval.
		userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
		expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
		createdAt: integer("created_at", { mode: "timestamp_ms" })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.notNull(),
	},
	(table) => [index("connect_requests_expires_idx").on(table.expiresAt)],
);
