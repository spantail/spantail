import { expect, it } from "vitest";

import { apiGet, apiJson, appFetch, signUpUser } from "../../../test/helpers";

// The test pool overrides INGEST_RATE_LIMITER to 10 requests / 60s (see
// vitest.config.ts); production uses the higher wrangler.jsonc limit.
const TEST_LIMIT = 10;

async function setup() {
	const admin = await signUpUser("Admin", "admin@example.com");
	const member = await signUpUser("Member", "member@example.com");
	const ws = (await (
		await apiJson(
			"POST",
			"/api/v2/workspaces",
			{ slug: "acme", name: "Acme" },
			admin,
		)
	).json()) as { id: string };
	await apiJson(
		"POST",
		`/api/v2/workspaces/${ws.id}/members`,
		{ email: "member@example.com" },
		admin,
	);
	const memberId = (
		(await (await apiGet("/api/v2/me", member)).json()) as {
			user: { id: string };
		}
	).user.id;
	const project = (await (
		await apiJson(
			"POST",
			`/api/v2/workspaces/${ws.id}/projects`,
			{ slug: "spantail", name: "Spantail", memberUserIds: [memberId] },
			admin,
		)
	).json()) as { id: string };
	return { admin, member, ws, project };
}

function createEntry(cookie: string, ws: string, project: string) {
	return apiJson(
		"POST",
		"/api/v2/work-entries",
		{
			workspaceId: ws,
			projectId: project,
			durationMinutes: 30,
			description: "work",
		},
		cookie,
	);
}

/** Issues a read+write PAT for the given session and returns its bearer token. */
async function createPat(cookie: string): Promise<string> {
	const { token } = (await (
		await apiJson(
			"POST",
			"/api/v2/tokens",
			{ name: "dev", scopes: ["read", "write"] },
			cookie,
		)
	).json()) as { token: string };
	return token;
}

/** Creates a work entry authenticated with a bearer token (PAT). */
function createEntryWithToken(token: string, ws: string, project: string) {
	return appFetch("/api/v2/work-entries", {
		method: "POST",
		headers: {
			authorization: `Bearer ${token}`,
			"content-type": "application/json",
		},
		body: JSON.stringify({
			workspaceId: ws,
			projectId: project,
			durationMinutes: 30,
			description: "work",
		}),
	});
}

it("rate-limits ingestion once a credential exceeds its quota", async () => {
	const { admin, ws, project } = await setup();

	// The limiter counts in fixed windows, so requests that straddle a window
	// boundary start a fresh count: allow up to two windows' worth of
	// successes, then demand the 429.
	let blocked = await createEntry(admin, ws.id, project.id);
	for (let sent = 1; blocked.status === 201 && sent <= 2 * TEST_LIMIT; sent++) {
		blocked = await createEntry(admin, ws.id, project.id);
	}
	expect(blocked.status).toBe(429);
	expect(blocked.headers.get("retry-after")).toBe("60");
	const body = (await blocked.json()) as { error: { code: string } };
	expect(body.error.code).toBe("rate_limited");
});

it("buckets the rate limit per credential, not globally", async () => {
	const { admin, member, ws, project } = await setup();

	// Exhaust the admin's bucket (up to two windows' worth, as above).
	let status = 201;
	for (let sent = 0; status === 201 && sent <= 2 * TEST_LIMIT; sent++) {
		status = (await createEntry(admin, ws.id, project.id)).status;
	}
	expect(status).toBe(429);

	// A different user still has their own quota.
	expect((await createEntry(member, ws.id, project.id)).status).toBe(201);
});

it("buckets PAT credentials per token, not per user", async () => {
	const { admin, ws, project } = await setup();
	const patA = await createPat(admin);
	const patB = await createPat(admin);

	// Exhaust one token's bucket (up to two windows' worth, as above).
	let status = 201;
	for (let sent = 0; status === 201 && sent <= 2 * TEST_LIMIT; sent++) {
		status = (await createEntryWithToken(patA, ws.id, project.id)).status;
	}
	expect(status).toBe(429);

	// The same user's *other* token has its own bucket (per-token keying).
	expect((await createEntryWithToken(patB, ws.id, project.id)).status).toBe(
		201,
	);
});
