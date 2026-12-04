import { expect, it } from "vitest";

import { appFetch } from "../../test/helpers";

// The /api/v2 skeleton: mounted next to /api/v1 with the same middleware chain
// and error shape. V2 feature routes add their own tests.

it("answers unknown /api/v2 paths with the structured not-found error", async () => {
	const res = await appFetch("/api/v2/does-not-exist");
	expect(res.status).toBe(404);
	expect(res.headers.get("x-spantail-version")).toBeTruthy();
	expect(await res.json()).toEqual({
		error: { code: "not_found", message: "Not found" },
	});
});

it("runs the /api/v1 auth middleware on /api/v2", async () => {
	const res = await appFetch("/api/v2/does-not-exist", {
		headers: { authorization: "Bearer spantail_pat_invalid" },
	});
	expect(res.status).toBe(401);
	expect(await res.json()).toMatchObject({
		error: { code: "unauthorized" },
	});
});

it("keeps /api/v1 served alongside /api/v2", async () => {
	const res = await appFetch("/api/v1/instance/email-enabled");
	expect(res.status).toBe(200);
});
