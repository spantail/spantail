import { type OauthProvider, oauthProviderSchema } from "@spantail/core";
import { count, eq, inArray } from "drizzle-orm";

import type { Database } from "../index";
import { account, session, user } from "../schema/auth";
import { workspaceMembers, workspaces } from "../schema/domain";

export type UserRow = typeof user.$inferSelect;

export async function countUsers(db: Database): Promise<number> {
	const rows = await db.select({ value: count() }).from(user);
	return rows[0]?.value ?? 0;
}

/** Number of instance admins; used to block removing the last one. */
export async function countAdmins(db: Database): Promise<number> {
	const rows = await db
		.select({ value: count() })
		.from(user)
		.where(eq(user.isAdmin, true));
	return rows[0]?.value ?? 0;
}

export async function findUserByEmail(
	db: Database,
	email: string,
): Promise<UserRow | undefined> {
	return db.select().from(user).where(eq(user.email, email)).get();
}

export async function getUserById(
	db: Database,
	id: string,
): Promise<UserRow | undefined> {
	return db.select().from(user).where(eq(user.id, id)).get();
}

export async function listUsersByIds(
	db: Database,
	ids: string[],
): Promise<UserRow[]> {
	if (ids.length === 0) return [];
	return db.select().from(user).where(inArray(user.id, ids));
}

export async function listUsers(db: Database): Promise<UserRow[]> {
	return db.select().from(user).orderBy(user.createdAt);
}

/** How a user signs in: the social providers linked, and whether a password is set. */
export interface SignInMethods {
	providers: OauthProvider[];
	hasPassword: boolean;
}

// Better Auth's provider id for an email + password account.
const PASSWORD_PROVIDER_ID = "credential";

function signInMethodsOf(providerIds: string[]): SignInMethods {
	const providers: OauthProvider[] = [];
	for (const providerId of providerIds) {
		const parsed = oauthProviderSchema.safeParse(providerId);
		if (parsed.success) providers.push(parsed.data);
	}
	return {
		providers,
		hasPassword: providerIds.includes(PASSWORD_PROVIDER_ID),
	};
}

/**
 * Sign-in methods per user, keyed by user id, from their auth accounts. Used
 * by the admin user list to show how each user signs in.
 */
export async function listSignInMethodsByUser(
	db: Database,
): Promise<Map<string, SignInMethods>> {
	const rows = await db
		.select({ userId: account.userId, providerId: account.providerId })
		.from(account);
	const idsByUser = new Map<string, string[]>();
	for (const row of rows) {
		const list = idsByUser.get(row.userId);
		if (list) list.push(row.providerId);
		else idsByUser.set(row.userId, [row.providerId]);
	}
	return new Map(
		[...idsByUser].map(([userId, ids]) => [userId, signInMethodsOf(ids)]),
	);
}

/** A single user's sign-in methods. */
export async function getSignInMethodsForUser(
	db: Database,
	userId: string,
): Promise<SignInMethods> {
	const rows = await db
		.select({ providerId: account.providerId })
		.from(account)
		.where(eq(account.userId, userId));
	return signInMethodsOf(rows.map((row) => row.providerId));
}

/**
 * The workspaces each user belongs to (id and name, by name), keyed by user
 * id. Used by the admin user list.
 */
export async function listWorkspacesByUser(
	db: Database,
): Promise<Map<string, Array<{ id: string; name: string }>>> {
	const rows = await db
		.select({
			userId: workspaceMembers.userId,
			id: workspaces.id,
			name: workspaces.name,
		})
		.from(workspaceMembers)
		.innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
		.orderBy(workspaces.name);
	const byUser = new Map<string, Array<{ id: string; name: string }>>();
	for (const { userId, id, name } of rows) {
		const list = byUser.get(userId);
		if (list) list.push({ id, name });
		else byUser.set(userId, [{ id, name }]);
	}
	return byUser;
}

export async function updateUser(
	db: Database,
	id: string,
	patch: Partial<
		Pick<
			UserRow,
			| "name"
			| "isAdmin"
			| "emailVerified"
			| "canManageTemplates"
			| "disabled"
			| "timezone"
			| "recordAgentSessionTitles"
			| "image"
		>
	>,
): Promise<UserRow | undefined> {
	const rows = await db
		.update(user)
		.set(patch)
		.where(eq(user.id, id))
		.returning();
	return rows[0];
}

/**
 * Removes every active session of a user. Used when disabling an account so the
 * lockout is immediate everywhere, including Better Auth's own session
 * endpoints (`/api/auth/get-session`) that the SPA route guards call directly.
 */
export async function deleteUserSessions(
	db: Database,
	userId: string,
): Promise<void> {
	await db.delete(session).where(eq(session.userId, userId));
}

export async function deleteUser(db: Database, id: string): Promise<boolean> {
	const rows = await db
		.delete(user)
		.where(eq(user.id, id))
		.returning({ id: user.id });
	return rows.length > 0;
}
