import { and, eq, isNull } from "drizzle-orm";

import type { Database } from "../index";
import { apiTokens, userIngestTokens } from "../schema/tokens";

export type ApiTokenRow = typeof apiTokens.$inferSelect;

export async function createApiToken(
	db: Database,
	input: {
		userId: string;
		name: string;
		tokenHash: string;
		scopes: ApiTokenRow["scopes"];
		expiresAt: Date | null;
	},
): Promise<ApiTokenRow> {
	const rows = await db
		.insert(apiTokens)
		.values({ id: crypto.randomUUID(), ...input })
		.returning();
	const row = rows[0];
	if (!row) throw new Error("api token insert returned no row");
	return row;
}

export async function listApiTokensForUser(
	db: Database,
	userId: string,
): Promise<ApiTokenRow[]> {
	return db
		.select()
		.from(apiTokens)
		.where(eq(apiTokens.userId, userId))
		.orderBy(apiTokens.createdAt);
}

export async function findApiTokenByHash(
	db: Database,
	tokenHash: string,
): Promise<ApiTokenRow | undefined> {
	return db
		.select()
		.from(apiTokens)
		.where(eq(apiTokens.tokenHash, tokenHash))
		.get();
}

export async function deleteApiToken(
	db: Database,
	userId: string,
	id: string,
): Promise<boolean> {
	const rows = await db
		.delete(apiTokens)
		.where(and(eq(apiTokens.id, id), eq(apiTokens.userId, userId)))
		.returning({ id: apiTokens.id });
	return rows.length > 0;
}

export async function touchApiToken(db: Database, id: string): Promise<void> {
	await db
		.update(apiTokens)
		.set({ lastUsedAt: new Date() })
		.where(eq(apiTokens.id, id));
}

export type UserIngestTokenRow = typeof userIngestTokens.$inferSelect;

export async function createUserIngestToken(
	db: Database,
	input: { userId: string; machineName: string; tokenHash: string },
): Promise<UserIngestTokenRow> {
	const rows = await db
		.insert(userIngestTokens)
		.values({ id: crypto.randomUUID(), ...input })
		.returning();
	const row = rows[0];
	if (!row) throw new Error("user ingest token insert returned no row");
	return row;
}

/** The user's connected machines: their tokens that are not revoked. */
export async function listUserIngestTokensForUser(
	db: Database,
	userId: string,
): Promise<UserIngestTokenRow[]> {
	return db
		.select()
		.from(userIngestTokens)
		.where(
			and(
				eq(userIngestTokens.userId, userId),
				isNull(userIngestTokens.revokedAt),
			),
		)
		.orderBy(userIngestTokens.createdAt);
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

/**
 * Revokes one of the user's tokens. The row is kept (with its machine name) so
 * what the machine sent stays attributable to it. Returns false when there is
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
