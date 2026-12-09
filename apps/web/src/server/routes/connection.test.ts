import { env } from "cloudflare:workers";
import { generateUserIngestToken } from "@spantail/core";
import { createDb, revokeUserIngestToken, updateUser } from "@spantail/db";
import { expect, it } from "vitest";

import {
	apiGet,
	appFetch,
	issueIngestToken,
	signUpUser,
} from "../../../test/helpers";

async function connect(email: string, machineName?: string) {
	const cookie = await signUpUser(email.split("@")[0] ?? "user", email);
	return issueIngestToken(cookie, machineName);
}

function check(token?: string) {
	return appFetch("/api/v2/connection", {
		headers: token ? { authorization: `Bearer ${token}` } : {},
	});
}

it("reports the token's user and machine", async () => {
	const { token, user } = await connect("ada@example.com", "ada-mac");
	const res = await check(token);
	expect(res.status).toBe(200);
	expect(await res.json()).toEqual({
		user: { id: user.id, name: user.name },
		machineName: "ada-mac",
	});
});

it("rejects a request without a valid ingest token", async () => {
	expect((await check()).status).toBe(401);
	expect((await check(generateUserIngestToken())).status).toBe(401);
	expect((await check("spantail_uit_short")).status).toBe(401);
});

it("stops accepting a revoked token immediately", async () => {
	const { token, tokenId, user } = await connect("bob@example.com");
	await revokeUserIngestToken(createDb(env.DB), user.id, tokenId);
	expect((await check(token)).status).toBe(401);
});

it("locks out a disabled account's ingest tokens", async () => {
	const { token, user } = await connect("cy@example.com");
	await updateUser(createDb(env.DB), user.id, { disabled: true });
	expect((await check(token)).status).toBe(401);
});

it("cannot read anything with an ingest token", async () => {
	const { token } = await connect("dee@example.com");
	const res = await appFetch("/api/v2/me", {
		headers: { authorization: `Bearer ${token}` },
	});
	expect(res.status).toBe(403);
});

it("rejects a session cookie on the check endpoint", async () => {
	const cookie = await signUpUser("eve", "eve@example.com");
	expect((await apiGet("/api/v2/connection", cookie)).status).toBe(401);
});

it("signs a machine out by revoking its own token", async () => {
	const { token } = await connect("fay@example.com", "fay-mac");
	const other = await issueIngestToken(
		await signUpUser("gus", "gus@example.com"),
		"gus-mac",
	);
	const res = await appFetch("/api/v2/connection", {
		method: "DELETE",
		headers: { authorization: `Bearer ${token}` },
	});
	expect(res.status).toBe(204);
	expect((await check(token)).status).toBe(401);
	expect((await check(other.token)).status).toBe(200);
	// Only an ingest token signs out: a session cannot revoke this way.
	const cookie = await signUpUser("hal", "hal@example.com");
	const viaSession = await appFetch("/api/v2/connection", {
		method: "DELETE",
		headers: { cookie },
	});
	expect(viaSession.status).toBe(401);
});
