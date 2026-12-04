import { expect, it } from "vitest";

import {
	apiGet,
	apiJson,
	appFetch,
	issueIngestToken,
	signUpUser,
} from "../../../test/helpers";

type Meta = Record<string, unknown> & { id: string; machineName: string };

async function list(cookie: string, query = ""): Promise<Response> {
	return apiGet(`/api/v2/ingest-tokens${query}`, cookie);
}

it("lists the user's own connected machines without secrets", async () => {
	const admin = await signUpUser("admin", "admin@example.com");
	const ada = await signUpUser("ada", "ada@example.com");
	await issueIngestToken(ada, "ada-mac");
	await issueIngestToken(admin, "admin-mac");

	const res = await list(ada);
	expect(res.status).toBe(200);
	const rows = (await res.json()) as Meta[];
	expect(rows.map((r) => r.machineName)).toEqual(["ada-mac"]);
	expect(Object.keys(rows[0] ?? {}).sort()).toEqual([
		"createdAt",
		"id",
		"lastUsedAt",
		"machineName",
		"revokedAt",
		"sessionCount",
	]);
});

it("revokes a token, which then stops working", async () => {
	await signUpUser("admin", "admin@example.com");
	const ada = await signUpUser("ada", "ada@example.com");
	const { token, tokenId } = await issueIngestToken(ada);

	const del = await apiJson(
		"DELETE",
		`/api/v2/ingest-tokens/${tokenId}`,
		undefined,
		ada,
	);
	expect(del.status).toBe(204);
	const check = await appFetch("/api/v2/connection", {
		headers: { authorization: `Bearer ${token}` },
	});
	expect(check.status).toBe(401);
	expect(await (await list(ada)).json()).toEqual([]);
});

it("cannot revoke another user's token", async () => {
	await signUpUser("admin", "admin@example.com");
	const ada = await signUpUser("ada", "ada@example.com");
	const bob = await signUpUser("bob", "bob@example.com");
	const { tokenId } = await issueIngestToken(ada);
	const res = await apiJson(
		"DELETE",
		`/api/v2/ingest-tokens/${tokenId}`,
		undefined,
		bob,
	);
	expect(res.status).toBe(404);
});

it("lets only an instance admin read another user's token metadata", async () => {
	const admin = await signUpUser("admin", "admin@example.com");
	const ada = await signUpUser("ada", "ada@example.com");
	const { user } = await issueIngestToken(ada, "ada-mac");

	const asAdmin = await list(admin, `?ownerUserId=${user.id}`);
	expect(asAdmin.status).toBe(200);
	expect(((await asAdmin.json()) as Meta[])[0]?.machineName).toBe("ada-mac");
	expect((await list(ada, `?ownerUserId=${user.id}`)).status).toBe(403);
});

it("is session-only: an ingest token cannot list or revoke", async () => {
	await signUpUser("admin", "admin@example.com");
	const ada = await signUpUser("ada", "ada@example.com");
	const { token, tokenId } = await issueIngestToken(ada);
	const auth = { authorization: `Bearer ${token}` };
	expect(
		(await appFetch("/api/v2/ingest-tokens", { headers: auth })).status,
	).toBe(403);
	expect(
		(
			await appFetch(`/api/v2/ingest-tokens/${tokenId}`, {
				method: "DELETE",
				headers: auth,
			})
		).status,
	).toBe(403);
});
