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
 * User ingest token: the write-only credential a machine receives when its
 * user connects it, or that the user issues in Settings to place in an
 * environment where nobody can sign in (CI). Every agent sends its activity
 * with it, and that activity always belongs to the token's user. Revoking
 * sets revokedAt and keeps the row, so what the token sent stays attributable
 * to it.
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
		// SHA-256 hex digest; the plaintext token is shown once and never stored.
		tokenHash: text("token_hash").notNull().unique(),
		lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }),
		// Set when the user revokes the token; a revoked token is rejected.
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
