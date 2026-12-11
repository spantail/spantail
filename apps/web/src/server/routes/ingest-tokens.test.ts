import { env } from "cloudflare:workers";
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
		"access",
		"createdAt",
		"expiresAt",
		"id",
		"kind",
		"lastUsedAt",
		"machineName",
		"revokedAt",
		"scopes",
		"sessionCount",
	]);
	expect(rows[0]).toMatchObject({ kind: "machine", expiresAt: null });
});

async function createEnvironmentToken(
	cookie: string,
	body: Record<string, unknown>,
): Promise<Response> {
	return apiJson("POST", "/api/v2/ingest-tokens", body, cookie);
}

const DAY_MS = 24 * 60 * 60 * 1000;

it("issues an environment token, shown once, listed with the signed-in devices", async () => {
	await signUpUser("admin", "admin@example.com");
	const ada = await signUpUser("ada", "ada@example.com");
	await issueIngestToken(ada, "ada-mac");

	const before = Date.now();
	const res = await createEnvironmentToken(ada, { name: "GitHub Actions" });
	expect(res.status).toBe(201);
	const created = (await res.json()) as Meta & {
		token: string;
		expiresAt: string;
	};
	expect(created).toMatchObject({
		kind: "environment",
		machineName: "GitHub Actions",
		revokedAt: null,
		lastUsedAt: null,
		sessionCount: 0,
	});
	expect(created.token).toMatch(/^spantail_uit_/);
	expect(created).not.toHaveProperty("tokenHash");
	expect(created).not.toHaveProperty("userId");
	// Default expiry: 90 days.
	const expiresIn = Date.parse(created.expiresAt) - before;
	expect(expiresIn).toBeGreaterThanOrEqual(90 * DAY_MS - 1000);
	expect(expiresIn).toBeLessThanOrEqual(90 * DAY_MS + 60_000);

	// It is the same write-only kind: it checks in as its user.
	const check = await appFetch("/api/v2/connection", {
		headers: { authorization: `Bearer ${created.token}` },
	});
	expect(check.status).toBe(200);
	expect(await check.json()).toMatchObject({ machineName: "GitHub Actions" });
	// The plaintext is never listed.
	const rows = (await (await list(ada)).json()) as Meta[];
	expect(rows.map((r) => [r.machineName, r.kind])).toEqual([
		["ada-mac", "machine"],
		["GitHub Actions", "environment"],
	]);
	expect(JSON.stringify(rows)).not.toContain(created.token);
});

it("issues an environment token with a chosen expiry, or none", async () => {
	await signUpUser("admin", "admin@example.com");
	const ada = await signUpUser("ada", "ada@example.com");
	const none = await createEnvironmentToken(ada, {
		name: "ci",
		expiresInDays: null,
	});
	expect(none.status).toBe(201);
	expect(((await none.json()) as Meta).expiresAt).toBeNull();
	const year = await createEnvironmentToken(ada, {
		name: "ci",
		expiresInDays: 365,
	});
	expect(year.status).toBe(201);
	for (const body of [
		{ name: "ci", expiresInDays: 7 },
		{ name: "" },
		{ name: "ci", kind: "machine" },
	]) {
		expect((await createEnvironmentToken(ada, body)).status).toBe(400);
	}
});

it("rejects an expired environment token like a revoked one", async () => {
	await signUpUser("admin", "admin@example.com");
	const ada = await signUpUser("ada", "ada@example.com");
	const created = (await (
		await createEnvironmentToken(ada, { name: "ci", expiresInDays: 30 })
	).json()) as Meta & { token: string };
	await env.DB.prepare(
		"update user_ingest_tokens set expires_at = ? where id = ?",
	)
		.bind(Date.now() - 1000, created.id)
		.run();

	const auth = { authorization: `Bearer ${created.token}` };
	expect((await appFetch("/api/v2/connection", { headers: auth })).status).toBe(
		401,
	);
	const ingest = await appFetch("/api/v2/ingest/agent-sessions", {
		method: "POST",
		headers: { ...auth, "content-type": "application/json" },
		body: JSON.stringify({
			product: "claude_code",
			productSessionId: "s1",
			startedAt: "2026-12-04T01:00:00Z",
		}),
	});
	expect(ingest.status).toBe(401);
	// Still listed, so it can be revoked and what it sent found.
	const rows = (await (await list(ada)).json()) as Meta[];
	expect(rows.map((r) => r.id)).toEqual([created.id]);
	expect(
		(
			await apiJson(
				"DELETE",
				`/api/v2/ingest-tokens/${created.id}`,
				undefined,
				ada,
			)
		).status,
	).toBe(204);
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

it("is session-only: an ingest token cannot list, issue, or revoke", async () => {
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
	expect(
		(
			await appFetch("/api/v2/ingest-tokens", {
				method: "POST",
				headers: { ...auth, "content-type": "application/json" },
				body: JSON.stringify({ name: "ci" }),
			})
		).status,
	).toBe(403);
});
