import { and, eq, getTableColumns, isNull, or, sql } from "drizzle-orm";
import type { CredentialAccessInput, TokenScope } from "#core";
import type { Database } from "../index";
import { userIngestTokens } from "../schema/tokens";
import { deviceAccessWrites } from "./credential-access";

export type UserIngestTokenRow = typeof userIngestTokens.$inferSelect;

export async function createUserIngestToken(
	db: Database,
	input: {
		userId: string;
		machineName: string;
		tokenHash: string;
		apiTokenHash?: string | null;
		kind?: UserIngestTokenRow["kind"];
		expiresAt?: Date | null;
	},
): Promise<UserIngestTokenRow> {
	const rows = await db
		.insert(userIngestTokens)
		.values({ id: crypto.randomUUID(), ...input })
		.returning();
	const row = rows[0];
	if (!row) throw new Error("user ingest token insert returned no row");
	return row;
}

/**
 * Signs a device in: its device row, holding both credentials' hashes and
 * the scopes and access allowed for its API credential, and its selection,
 * in one batch.
 */
export async function createSignedInDevice(
	db: Database,
	input: {
		userId: string;
		machineName: string;
		tokenHash: string;
		apiTokenHash: string;
		scopes: TokenScope[];
		access: CredentialAccessInput;
	},
): Promise<void> {
	const id = crypto.randomUUID();
	const { access, ...device } = input;
	await db.batch([
		db
			.insert(userIngestTokens)
			.values({ id, ...device, kind: "machine", access: access.mode }),
		...deviceAccessWrites(db, id, access).slice(1),
	]);
}

/**
 * The user's signed-in devices: their tokens that are not revoked — signed-in
 * devices and environment tokens, expired ones included — each with the
 * number of the user's agent sessions that began on it. With
 * `includeRevoked`, revoked tokens that still carry sessions are listed too,
 * so a lost device's sessions can be found and cleaned up after its token is
 * revoked.
 */
export async function listUserIngestTokensForUser(
	db: Database,
	userId: string,
	options: { includeRevoked?: boolean } = {},
): Promise<Array<UserIngestTokenRow & { sessionCount: number }>> {
	// Qualified by hand: in a single-table select Drizzle leaves column names
	// unqualified, which would bind them inside the subquery.
	const sessionCount = sql<number>`(select count(*) from agent_sessions s where s.ingest_token_id = ${sql.raw('"user_ingest_tokens"."id"')} and s.user_id = ${sql.raw('"user_ingest_tokens"."user_id"')} and s.top_level_session_id is null)`;
	const rows = await db
		.select({ ...getTableColumns(userIngestTokens), sessionCount })
		.from(userIngestTokens)
		.where(
			and(
				eq(userIngestTokens.userId, userId),
				options.includeRevoked
					? or(isNull(userIngestTokens.revokedAt), sql`${sessionCount} > 0`)
					: isNull(userIngestTokens.revokedAt),
			),
		)
		.orderBy(userIngestTokens.createdAt);
	return rows.map((row) => ({
		...row,
		sessionCount: Number(row.sessionCount),
	}));
}

export async function findUserIngestTokenByHash(
	db: Database,
	tokenHash: string,
): Promise<UserIngestTokenRow | undefined> {
	return db
		.select()
		.from(userIngestTokens)
		.where(eq(userIngestTokens.tokenHash, tokenHash))
		.get();
}

/** A signed-in device, by the hash of its API token. */
export async function findUserIngestTokenByApiTokenHash(
	db: Database,
	apiTokenHash: string,
): Promise<UserIngestTokenRow | undefined> {
	return db
		.select()
		.from(userIngestTokens)
		.where(eq(userIngestTokens.apiTokenHash, apiTokenHash))
		.get();
}

/**
 * Revokes one of the user's tokens. The row is kept (with its device name) so
 * what the device sent stays attributable to it. Returns false when there is
 * no such active token.
 */
export async function revokeUserIngestToken(
	db: Database,
	userId: string,
	id: string,
): Promise<boolean> {
	const rows = await db
		.update(userIngestTokens)
		.set({ revokedAt: new Date() })
		.where(
			and(
				eq(userIngestTokens.id, id),
				eq(userIngestTokens.userId, userId),
				isNull(userIngestTokens.revokedAt),
			),
		)
		.returning({ id: userIngestTokens.id });
	return rows.length > 0;
}

export async function touchUserIngestToken(
	db: Database,
	id: string,
): Promise<void> {
	await db
		.update(userIngestTokens)
		.set({ lastUsedAt: new Date() })
		.where(eq(userIngestTokens.id, id));
}

export async function getUserIngestTokenById(
	db: Database,
	id: string,
): Promise<UserIngestTokenRow | undefined> {
	return db
		.select()
		.from(userIngestTokens)
		.where(eq(userIngestTokens.id, id))
		.get();
}
