import {
	approveCredentialInputSchema,
	CONNECT_POLL_INTERVAL_SECONDS,
	CONNECT_REQUEST_TTL_SECONDS,
	type ConnectPollResult,
	type ConnectRequest,
	type ConnectStart,
	generateConnectDeviceCode,
	generateConnectUserCode,
	generateDeviceApiToken,
	generateUserIngestToken,
	hashToken,
	isUserIngestTokenFormat,
	normalizeConnectUserCode,
	pollConnectInputSchema,
	startConnectInputSchema,
} from "@spantail/core";
import {
	consumeConnectRequest,
	createConnectRequest,
	createSignedInDevice,
	decideConnectRequest,
	deleteExpiredConnectRequests,
	findConnectRequestByDeviceCodeHash,
	findPendingConnectRequest,
	findUserIngestTokenByHash,
	getUserById,
	revokeUserIngestToken,
} from "@spantail/db";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";

import { appBaseUrl } from "../lib/app-base-url";
import {
	listAccessOptions,
	requireAccessWithinReach,
} from "../lib/credential-access";
import { AppError } from "../lib/errors";
import { validate } from "../lib/validate";
import { requireSession } from "../middleware/auth";
import type { AppEnv } from "../types";

/**
 * The client side of connecting is unauthenticated (the machine has no
 * credential yet), so it is rate-limited per client address instead of per
 * credential.
 */
const connectRateLimit = createMiddleware<AppEnv>(async (c, next) => {
	const ip = c.req.header("cf-connecting-ip") ?? "unknown";
	const { success } = await c.env.INGEST_RATE_LIMITER.limit({
		key: `connect:${ip}`,
	});
	if (!success) {
		throw new AppError("rate_limited", "Too many requests; slow down");
	}
	await next();
});

function requireUserCode(param: string): string {
	const code = normalizeConnectUserCode(param);
	if (!code) throw new AppError("not_found", "Connection request not found");
	return code;
}

/**
 * Connecting a machine (device authorization). The client starts a request
 * and shows its user code; the user approves it in the browser at /connect;
 * the client polls and receives the signed-in device's ingest token and API
 * token exactly once.
 */
export const connectRoutes = new Hono<AppEnv>()
	.post("/", connectRateLimit, async (c) => {
		const input = validate(startConnectInputSchema, await c.req.json());
		const now = new Date();
		await deleteExpiredConnectRequests(c.var.db, now);

		// A reconnecting machine presents its current ingest token so its
		// device (both credentials) is replaced.
		// An unknown or revoked one is ignored: the machine simply connects anew.
		let replacesTokenId: string | null = null;
		if (input.currentToken && isUserIngestTokenFormat(input.currentToken)) {
			const current = await findUserIngestTokenByHash(
				c.var.db,
				await hashToken(input.currentToken),
			);
			replacesTokenId = current?.id ?? null;
		}

		const deviceCode = generateConnectDeviceCode();
		const userCode = generateConnectUserCode();
		await createConnectRequest(c.var.db, {
			deviceCodeHash: await hashToken(deviceCode),
			userCode,
			machineName: input.machineName,
			replacesTokenId,
			expiresAt: new Date(now.getTime() + CONNECT_REQUEST_TTL_SECONDS * 1000),
		});

		const verificationUri = `${appBaseUrl(c.env, c.req.raw)}/connect`;
		const body: ConnectStart = {
			deviceCode,
			userCode,
			verificationUri,
			verificationUriComplete: `${verificationUri}?code=${userCode}`,
			expiresIn: CONNECT_REQUEST_TTL_SECONDS,
			interval: CONNECT_POLL_INTERVAL_SECONDS,
		};
		return c.json(body, 201);
	})
	.post("/token", connectRateLimit, async (c) => {
		const input = validate(pollConnectInputSchema, await c.req.json());
		const request = await findConnectRequestByDeviceCodeHash(
			c.var.db,
			await hashToken(input.deviceCode),
			new Date(),
		);
		if (!request) {
			throw new AppError(
				"not_found",
				"Connection request not found or expired",
			);
		}
		if (request.status === "pending") {
			return c.json({ status: "pending" } satisfies ConnectPollResult);
		}

		// Decided: consume the request so the token is issued at most once.
		const consumed = await consumeConnectRequest(c.var.db, request.id);
		if (!consumed) {
			throw new AppError(
				"not_found",
				"Connection request not found or expired",
			);
		}
		if (consumed.status === "denied" || !consumed.userId) {
			throw new AppError("forbidden", "The connection was denied");
		}
		const user = await getUserById(c.var.db, consumed.userId);
		if (!user || user.disabled) {
			throw new AppError("forbidden", "The connection was denied");
		}

		// An approval always records what the user chose for the API
		// credential; one without it grants nothing.
		if (!consumed.scopes?.length || !consumed.access) {
			throw new AppError("forbidden", "The connection was denied");
		}

		// The signed-in device holds both credentials; only their hashes are
		// stored, and revoking the device stops both.
		const ingestToken = generateUserIngestToken();
		const apiToken = generateDeviceApiToken();
		await createSignedInDevice(c.var.db, {
			userId: user.id,
			machineName: consumed.machineName,
			tokenHash: await hashToken(ingestToken),
			apiTokenHash: await hashToken(apiToken),
			scopes: consumed.scopes,
			access: consumed.access,
		});
		// Scoped to the approving user: a client cannot revoke someone else's
		// token by presenting it.
		if (consumed.replacesTokenId) {
			await revokeUserIngestToken(c.var.db, user.id, consumed.replacesTokenId);
		}
		const body: ConnectPollResult = {
			status: "connected",
			ingestToken,
			apiToken,
			machineName: consumed.machineName,
			user: { id: user.id, name: user.name },
		};
		return c.json(body);
	})
	// The approval page reads the request it is about to approve.
	.get("/requests/:userCode", async (c) => {
		requireSession(c);
		const userCode = requireUserCode(c.req.param("userCode"));
		const request = await findPendingConnectRequest(
			c.var.db,
			userCode,
			new Date(),
		);
		if (!request) {
			throw new AppError("not_found", "Connection request not found");
		}
		const body: ConnectRequest = {
			userCode: request.userCode,
			machineName: request.machineName,
			expiresAt: request.expiresAt.toISOString(),
		};
		return c.json(body);
	})
	// Approving is interactive consent: a browser session only, never a token.
	// The user chooses the API credential's scopes and access; the access
	// stays within what they can reach with those scopes.
	.post("/requests/:userCode/approve", async (c) => {
		const { user } = requireSession(c);
		const input = validate(approveCredentialInputSchema, await c.req.json());
		requireAccessWithinReach(
			await listAccessOptions(c.var.db, user, input.scopes),
			input.access,
		);
		const decided = await decideConnectRequest(
			c.var.db,
			requireUserCode(c.req.param("userCode")),
			{ status: "approved", userId: user.id, ...input },
			new Date(),
		);
		if (!decided) {
			throw new AppError("not_found", "Connection request not found");
		}
		return c.body(null, 204);
	})
	.post("/requests/:userCode/deny", async (c) => {
		requireSession(c);
		const decided = await decideConnectRequest(
			c.var.db,
			requireUserCode(c.req.param("userCode")),
			{ status: "denied" },
			new Date(),
		);
		if (!decided) {
			throw new AppError("not_found", "Connection request not found");
		}
		return c.body(null, 204);
	});
