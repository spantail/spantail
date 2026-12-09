import { afterEach, expect, it } from "vitest";

import { apiGet, signUpUser } from "../../../test/helpers";
import { setUpdateCheckFetchForTests } from "../lib/update-check";

afterEach(() => setUpdateCheckFetchForTests(null));

const tagResponse = (tag: string) =>
	new Response(JSON.stringify({ tag_name: tag }), {
		headers: { "content-type": "application/json" },
	});

it("returns the instance version standing to an admin", async () => {
	setUpdateCheckFetchForTests(async () => tagResponse("v9.9.9"));
	const admin = await signUpUser("Admin", "admin@example.com");

	const res = await apiGet("/api/v2/instance", admin);
	expect(res.status).toBe(200);
	const body = (await res.json()) as {
		version: string;
		latestVersion: string | null;
		updateAvailable: boolean;
	};
	// version comes from the build's __APP_VERSION__; assert it's populated
	// rather than a specific tag (it varies with the checkout).
	expect(typeof body.version).toBe("string");
	expect(body.version.length).toBeGreaterThan(0);
	expect(body.latestVersion).toBe("v9.9.9");
});

it("lets a non-admin member read the instance version too", async () => {
	setUpdateCheckFetchForTests(async () => tagResponse("v9.9.9"));
	await signUpUser("Admin", "admin@example.com");
	const member = await signUpUser("Member", "member@example.com");

	const res = await apiGet("/api/v2/instance", member);
	expect(res.status).toBe(200);
	const body = (await res.json()) as { latestVersion: string | null };
	expect(body.latestVersion).toBe("v9.9.9");
});

it("never runs the update check for an anonymous caller", async () => {
	let checked = false;
	setUpdateCheckFetchForTests(async () => {
		checked = true;
		return tagResponse("v9.9.9");
	});
	await signUpUser("Admin", "admin@example.com");

	const res = await apiGet("/api/v2/instance");
	expect(res.status).toBe(200);
	const body = (await res.json()) as Record<string, unknown>;
	expect(checked).toBe(false);
	expect(body).not.toHaveProperty("latestVersion");
	expect(body).not.toHaveProperty("updateAvailable");
	expect(body).not.toHaveProperty("githubAppEnabled");
});

it("reports no update when the upstream check is unavailable", async () => {
	setUpdateCheckFetchForTests(async () => {
		throw new Error("offline");
	});
	const admin = await signUpUser("Admin", "admin@example.com");

	const res = await apiGet("/api/v2/instance", admin);
	expect(res.status).toBe(200);
	const body = (await res.json()) as {
		latestVersion: string | null;
		updateAvailable: boolean;
	};
	expect(body.latestVersion).toBeNull();
	expect(body.updateAvailable).toBe(false);
});

it("gives up on a stalled update check", async () => {
	// Never answers; only the timeout's abort ends it.
	setUpdateCheckFetchForTests(
		(_url, init) =>
			new Promise((_resolve, reject) => {
				init?.signal?.addEventListener("abort", () =>
					reject(init.signal?.reason),
				);
			}),
	);
	const admin = await signUpUser("Admin", "admin@example.com");

	const res = await apiGet("/api/v2/instance", admin);
	expect(res.status).toBe(200);
	expect(await res.json()).toMatchObject({
		latestVersion: null,
		updateAvailable: false,
	});
}, 10_000);
