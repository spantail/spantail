import type {
	CredentialAccessInput,
	CredentialAccessMode,
} from "@spantail/core";
import { and, count, desc, eq, or } from "drizzle-orm";

import type { Database } from "../index";
import {
	deviceCode,
	oauthAccessToken,
	oauthClient,
	oauthClientResource,
	oauthConsent,
	oauthRefreshToken,
} from "../schema/oauth";
import { consentAccessWrites } from "./credential-access";

/**
 * The owner reference of every OAuth app an instance admin registers. Apps
 * belong to the instance, not to the admin who registered them; MCP clients
 * (discovered from their metadata documents) have none.
 */
export const OAUTH_APP_REFERENCE = "instance";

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
	grant: {
		id: string;
		scopes: string[];
		access: CredentialAccessMode;
		lastUsedAt: Date | null;
	} | null;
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
			grantAccess: oauthConsent.access,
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
					access: row.grantAccess ?? "selected",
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
	access: CredentialAccessMode;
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
			access: oauthConsent.access,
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

/** An OAuth app an instance admin registered, as Settings lists it. */
export interface OAuthAppRow {
	clientId: string;
	name: string | null;
	grantTypes: string[];
	redirectUris: string[];
	scopes: string[];
	createdAt: Date | null;
	approvalCount: number;
}

export async function listOAuthApps(db: Database): Promise<OAuthAppRow[]> {
	const rows = await db
		.select({
			clientId: oauthClient.clientId,
			name: oauthClient.name,
			grantTypes: oauthClient.grantTypes,
			redirectUris: oauthClient.redirectUris,
			scopes: oauthClient.scopes,
			createdAt: oauthClient.createdAt,
			approvalCount: count(oauthConsent.id),
		})
		.from(oauthClient)
		.leftJoin(oauthConsent, eq(oauthConsent.clientId, oauthClient.clientId))
		.where(eq(oauthClient.referenceId, OAUTH_APP_REFERENCE))
		.groupBy(oauthClient.clientId)
		.orderBy(desc(oauthClient.createdAt));
	return rows.map((row) => ({
		...row,
		grantTypes: parseStringArray(row.grantTypes),
		redirectUris: parseStringArray(row.redirectUris),
		scopes: parseStringArray(row.scopes),
	}));
}

/** Whether `clientId` is an OAuth app an instance admin registered. */
export async function isOAuthApp(
	db: Database,
	clientId: string,
): Promise<boolean> {
	const row = await db
		.select({ id: oauthClient.id })
		.from(oauthClient)
		.where(
			and(
				eq(oauthClient.clientId, clientId),
				eq(oauthClient.referenceId, OAUTH_APP_REFERENCE),
			),
		)
		.get();
	return row !== undefined;
}

/**
 * Binds an app to exactly `resource`: the provider links every client it
 * registers to the MCP endpoint, while an app is for the REST API alone.
 */
export async function setOAuthAppResource(
	db: Database,
	clientId: string,
	resource: string,
): Promise<void> {
	await db.batch([
		db
			.delete(oauthClientResource)
			.where(eq(oauthClientResource.clientId, clientId)),
		db.insert(oauthClientResource).values({
			id: crypto.randomUUID(),
			clientId,
			resourceId: resource,
		}),
	]);
}

/**
 * Deletes an app with every person's approval of it, every token issued to
 * it, and its pending device authorizations, in one batch: the app stops at
 * once. Returns false when no such app exists.
 */
export async function deleteOAuthApp(
	db: Database,
	clientId: string,
): Promise<boolean> {
	if (!(await isOAuthApp(db, clientId))) return false;
	await db.batch([
		db.delete(oauthAccessToken).where(eq(oauthAccessToken.clientId, clientId)),
		db
			.delete(oauthRefreshToken)
			.where(eq(oauthRefreshToken.clientId, clientId)),
		db.delete(oauthConsent).where(eq(oauthConsent.clientId, clientId)),
		db.delete(deviceCode).where(eq(deviceCode.oauthClientId, clientId)),
		db
			.delete(oauthClientResource)
			.where(eq(oauthClientResource.clientId, clientId)),
		db.delete(oauthClient).where(eq(oauthClient.clientId, clientId)),
	]);
	return true;
}

/** A pending device authorization, looked up by the code a person enters. */
export interface DeviceAuthorizationRow {
	id: string;
	userId: string | null;
	status: string;
	expiresAt: Date;
	oauthClientId: string | null;
	scopes: string[];
}

/**
 * Finds a device authorization by its user code, as entered (`abcd-efgh`) or
 * as generated (`ABCDEFGH`).
 */
export async function findDeviceAuthorizationByUserCode(
	db: Database,
	userCode: string,
): Promise<DeviceAuthorizationRow | undefined> {
	const normalized = userCode.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
	const row = await db
		.select({
			id: deviceCode.id,
			userId: deviceCode.userId,
			status: deviceCode.status,
			expiresAt: deviceCode.expiresAt,
			oauthClientId: deviceCode.oauthClientId,
			scope: deviceCode.scope,
		})
		.from(deviceCode)
		.where(
			or(
				eq(deviceCode.userCode, userCode),
				eq(deviceCode.userCode, normalized),
			),
		)
		.get();
	if (!row) return undefined;
	const { scope, ...rest } = row;
	return { ...rest, scopes: scope ? scope.split(" ").filter(Boolean) : [] };
}

/**
 * Records a person's approval of a script app's device authorization: the
 * authorization keeps only the scopes they approved, and their grant to the
 * app, with the access they chose, is created (or replaced, like a new
 * approval on the consent screen) in the same batch, so the tokens the app receives are accepted from the start.
 */
export async function recordDeviceApproval(
	db: Database,
	input: {
		deviceAuthorizationId: string;
		clientId: string;
		userId: string;
		scopes: string[];
		access: CredentialAccessInput;
	},
): Promise<void> {
	const existing = await db
		.select({ id: oauthConsent.id })
		.from(oauthConsent)
		.where(
			and(
				eq(oauthConsent.clientId, input.clientId),
				eq(oauthConsent.userId, input.userId),
			),
		)
		.get();
	const scopes = JSON.stringify(input.scopes);
	const now = new Date();
	const consentId = existing?.id ?? crypto.randomUUID();
	await db.batch([
		db
			.update(deviceCode)
			.set({ scope: input.scopes.join(" ") })
			.where(eq(deviceCode.id, input.deviceAuthorizationId)),
		existing
			? db
					.update(oauthConsent)
					.set({ scopes, updatedAt: now })
					.where(eq(oauthConsent.id, consentId))
			: db.insert(oauthConsent).values({
					id: consentId,
					clientId: input.clientId,
					userId: input.userId,
					scopes,
					createdAt: now,
					updatedAt: now,
				}),
		...consentAccessWrites(db, consentId, input.access),
	]);
}
