import { and, desc, eq } from "drizzle-orm";

import type { Database } from "../index";
import {
	oauthAccessToken,
	oauthClient,
	oauthConsent,
	oauthRefreshToken,
} from "../schema/oauth";

/**
 * The plugin stores array fields as JSON text. Anything unparsable reads as
 * empty, so a malformed row grants nothing.
 */
function parseStringArray(value: string | null): string[] {
	if (!value) return [];
	try {
		const parsed: unknown = JSON.parse(value);
		return Array.isArray(parsed)
			? parsed.filter((v): v is string => typeof v === "string")
			: [];
	} catch {
		return [];
	}
}

/**
 * Everything a request needs to decide whether an OAuth access token is
 * accepted: the token, the grant it was issued under (null once revoked), and
 * whether its client is disabled. Looked up by the token's stored hash.
 */
export interface OAuthAccessTokenGrant {
	tokenId: string;
	userId: string | null;
	clientId: string;
	resources: string[];
	scopes: string[];
	expiresAt: Date | null;
	revoked: boolean;
	clientDisabled: boolean;
	grant: { id: string; scopes: string[]; lastUsedAt: Date | null } | null;
}

export async function findOAuthAccessTokenGrant(
	db: Database,
	tokenHash: string,
): Promise<OAuthAccessTokenGrant | undefined> {
	const row = await db
		.select({
			tokenId: oauthAccessToken.id,
			userId: oauthAccessToken.userId,
			clientId: oauthAccessToken.clientId,
			resources: oauthAccessToken.resources,
			scopes: oauthAccessToken.scopes,
			expiresAt: oauthAccessToken.expiresAt,
			revoked: oauthAccessToken.revoked,
			clientDisabled: oauthClient.disabled,
			grantId: oauthConsent.id,
			grantScopes: oauthConsent.scopes,
			grantLastUsedAt: oauthConsent.lastUsedAt,
		})
		.from(oauthAccessToken)
		.innerJoin(oauthClient, eq(oauthClient.clientId, oauthAccessToken.clientId))
		.leftJoin(
			oauthConsent,
			and(
				eq(oauthConsent.clientId, oauthAccessToken.clientId),
				eq(oauthConsent.userId, oauthAccessToken.userId),
			),
		)
		.where(eq(oauthAccessToken.token, tokenHash))
		.get();
	if (!row) return undefined;
	return {
		tokenId: row.tokenId,
		userId: row.userId,
		clientId: row.clientId,
		resources: parseStringArray(row.resources),
		scopes: parseStringArray(row.scopes),
		expiresAt: row.expiresAt,
		revoked: row.revoked !== null,
		clientDisabled: row.clientDisabled === true,
		grant: row.grantId
			? {
					id: row.grantId,
					scopes: parseStringArray(row.grantScopes),
					lastUsedAt: row.grantLastUsedAt,
				}
			: null,
	};
}

export async function touchOAuthGrant(db: Database, id: string): Promise<void> {
	await db
		.update(oauthConsent)
		.set({ lastUsedAt: new Date() })
		.where(eq(oauthConsent.id, id));
}

/** One client a person approved, as Signed-in devices lists it. */
export interface OAuthGrantRow {
	id: string;
	clientId: string;
	clientName: string | null;
	clientUri: string | null;
	scopes: string[];
	createdAt: Date | null;
	lastUsedAt: Date | null;
}

export async function listOAuthGrantsForUser(
	db: Database,
	userId: string,
): Promise<OAuthGrantRow[]> {
	const rows = await db
		.select({
			id: oauthConsent.id,
			clientId: oauthConsent.clientId,
			clientName: oauthClient.name,
			clientUri: oauthClient.uri,
			scopes: oauthConsent.scopes,
			createdAt: oauthConsent.createdAt,
			lastUsedAt: oauthConsent.lastUsedAt,
		})
		.from(oauthConsent)
		.innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
		.where(eq(oauthConsent.userId, userId))
		.orderBy(desc(oauthConsent.createdAt));
	return rows.map((row) => ({ ...row, scopes: parseStringArray(row.scopes) }));
}

/**
 * Revokes a person's grant to a client: the grant and every token issued to
 * that client for that person go, in one batch, so the client stops at once
 * and cannot refresh its way back. Returns false when the grant is not the
 * user's.
 */
export async function revokeOAuthGrant(
	db: Database,
	userId: string,
	id: string,
): Promise<boolean> {
	const grant = await db
		.select({ clientId: oauthConsent.clientId })
		.from(oauthConsent)
		.where(and(eq(oauthConsent.id, id), eq(oauthConsent.userId, userId)))
		.get();
	if (!grant) return false;
	const ofClient = (
		table: typeof oauthAccessToken | typeof oauthRefreshToken,
	) => and(eq(table.clientId, grant.clientId), eq(table.userId, userId));
	await db.batch([
		db.delete(oauthAccessToken).where(ofClient(oauthAccessToken)),
		db.delete(oauthRefreshToken).where(ofClient(oauthRefreshToken)),
		db.delete(oauthConsent).where(eq(oauthConsent.id, id)),
	]);
	return true;
}
