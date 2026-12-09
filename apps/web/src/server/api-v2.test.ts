import { expect, it } from "vitest";

import { apiGet, apiJson, appFetch, signUpUser } from "../../test/helpers";

// Spantail's API is one versioned path, /api/v2; main's V1 /api/v1 is gone.

it("answers unknown /api/v2 paths with the structured not-found error", async () => {
	const res = await appFetch("/api/v2/does-not-exist");
	expect(res.status).toBe(404);
	expect(res.headers.get("x-spantail-version")).toBeTruthy();
	expect(await res.json()).toEqual({
		error: { code: "not_found", message: "Not found" },
	});
});

it("runs the auth middleware on /api/v2", async () => {
	const res = await appFetch("/api/v2/does-not-exist", {
		headers: { authorization: "Bearer spantail_pat_invalid" },
	});
	expect(res.status).toBe(401);
	expect(await res.json()).toMatchObject({
		error: { code: "unauthorized" },
	});
});

it("answers every /api/v1 path with 410 and a pointer to update", async () => {
	for (const path of ["/api/v1", "/api/v1/me", "/api/v1/work-entries"]) {
		const res = await appFetch(path, { method: "POST" });
		expect(res.status).toBe(410);
		const body = (await res.json()) as {
			error: { code: string; message: string };
		};
		expect(body.error.code).toBe("gone");
		expect(body.error.message).toContain("/api/v2");
		expect(body.error.message).toContain("npm i -g spantail@latest");
	}
});

it("rejects request fields and query parameters it does not know", async () => {
	const admin = await signUpUser("Admin", "admin@example.com");
	const body = await apiJson(
		"POST",
		"/api/v2/workspaces",
		{ slug: "acme", name: "Acme", colour: "red" },
		admin,
	);
	expect(body.status).toBe(400);
	expect(await body.json()).toMatchObject({
		error: { code: "bad_request" },
	});
	const query = await apiGet("/api/v2/reports?sortBy=name", admin);
	expect(query.status).toBe(400);
});
