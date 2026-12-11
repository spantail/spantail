import type { CredentialAccessInput, TokenScope } from "@spantail/core";
import { and, eq, gt, lt } from "drizzle-orm";

import type { Database } from "../index";
import { connectRequests } from "../schema/tokens";

export type ConnectRequestRow = typeof connectRequests.$inferSelect;

export async function createConnectRequest(
	db: Database,
	input: {
		deviceCodeHash: string;
		userCode: string;
		machineName: string;
		replacesTokenId: string | null;
		expiresAt: Date;
	},
): Promise<ConnectRequestRow> {
	const rows = await db
		.insert(connectRequests)
		.values({ id: crypto.randomUUID(), ...input })
		.returning();
	const row = rows[0];
	if (!row) throw new Error("connect request insert returned no row");
	return row;
}

/** Drops requests past their expiry; they can no longer be approved or polled. */
export async function deleteExpiredConnectRequests(
	db: Database,
	now: Date,
): Promise<void> {
	await db.delete(connectRequests).where(lt(connectRequests.expiresAt, now));
}

/** A live (unexpired) request still waiting for approval, by user code. */
export async function findPendingConnectRequest(
	db: Database,
	userCode: string,
	now: Date,
): Promise<ConnectRequestRow | undefined> {
	return db
		.select()
		.from(connectRequests)
		.where(
			and(
				eq(connectRequests.userCode, userCode),
				eq(connectRequests.status, "pending"),
				gt(connectRequests.expiresAt, now),
			),
		)
		.get();
}

/** A live (unexpired) request, by device code hash. */
export async function findConnectRequestByDeviceCodeHash(
	db: Database,
	deviceCodeHash: string,
	now: Date,
): Promise<ConnectRequestRow | undefined> {
	return db
		.select()
		.from(connectRequests)
		.where(
			and(
				eq(connectRequests.deviceCodeHash, deviceCodeHash),
				gt(connectRequests.expiresAt, now),
			),
		)
		.get();
}

/**
 * Approves (with the scopes and access the user chose for the device's API
 * credential) or denies a live pending request. Returns false when the request
 * is gone, expired, or already decided.
 */
export async function decideConnectRequest(
	db: Database,
	userCode: string,
	decision:
		| {
				status: "approved";
				userId: string;
				scopes: TokenScope[];
				access: CredentialAccessInput;
		  }
		| { status: "denied" },
	now: Date,
): Promise<boolean> {
	const rows = await db
		.update(connectRequests)
		.set(decision)
		.where(
			and(
				eq(connectRequests.userCode, userCode),
				eq(connectRequests.status, "pending"),
				gt(connectRequests.expiresAt, now),
			),
		)
		.returning({ id: connectRequests.id });
	return rows.length > 0;
}

/**
 * Deletes a request and returns it, so that of concurrent polls exactly one
 * consumes it (and receives the token).
 */
export async function consumeConnectRequest(
	db: Database,
	id: string,
): Promise<ConnectRequestRow | undefined> {
	const rows = await db
		.delete(connectRequests)
		.where(eq(connectRequests.id, id))
		.returning();
	return rows[0];
}
