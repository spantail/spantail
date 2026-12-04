import { env } from "cloudflare:workers";
import { generateUserIngestToken, hashToken } from "@spantail/core";
import {
	createDb,
	createUserIngestToken,
	deleteUserIngestToken,
	updateUser,
} from "@spantail/db";
import { expect, it } from "vitest";

import { apiGet, appFetch, signUpUser } from "../../../test/helpers";

async function connect(email: string, machineName = "laptop") {
	const cookie = await signUpUser(email.split("@")[0] ?? "user", email);
	const me = (await (await apiGet("/api/v1/me", cookie)).json()) as {
		user: { id: string; name: string };
	};
	const token = generateUserIngestToken();
	const row = await createUserIngestToken(createDb(env.DB), {
		userId: me.user.id,
		machineName,
		tokenHash: await hashToken(token),
	});
	return { token, tokenId: row.id, user: me.user };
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
	await deleteUserIngestToken(createDb(env.DB), user.id, tokenId);
	expect((await check(token)).status).toBe(401);
});

it("locks out a disabled account's ingest tokens", async () => {
	const { token, user } = await connect("cy@example.com");
	await updateUser(createDb(env.DB), user.id, { disabled: true });
	expect((await check(token)).status).toBe(401);
});

it("cannot read anything with an ingest token", async () => {
	const { token } = await connect("dee@example.com");
	const res = await appFetch("/api/v1/me", {
		headers: { authorization: `Bearer ${token}` },
	});
	expect(res.status).toBe(403);
});

it("rejects a session cookie on the check endpoint", async () => {
	const cookie = await signUpUser("eve", "eve@example.com");
	expect((await apiGet("/api/v2/connection", cookie)).status).toBe(401);
});
