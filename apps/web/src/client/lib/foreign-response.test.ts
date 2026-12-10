import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isForeignResponse, reloadForSignIn } from "./foreign-response";

describe("isForeignResponse", () => {
	it("treats a redirect as foreign", () => {
		const res = { type: "opaqueredirect", status: 0, headers: new Headers() };
		expect(isForeignResponse(res as Response)).toBe(true);
	});

	it("treats a non-JSON body as foreign", () => {
		const res = new Response("<html></html>", {
			headers: { "content-type": "text/html" },
		});
		expect(isForeignResponse(res)).toBe(true);
	});

	it("accepts the API's JSON, errors included, and an empty body", () => {
		const json = { "content-type": "application/json; charset=UTF-8" };
		expect(isForeignResponse(new Response("{}", { headers: json }))).toBe(
			false,
		);
		expect(
			isForeignResponse(new Response("{}", { status: 401, headers: json })),
		).toBe(false);
		expect(isForeignResponse(new Response(null, { status: 204 }))).toBe(false);
		// Accepting an invitation answers an empty 201.
		expect(isForeignResponse(new Response(null, { status: 201 }))).toBe(false);
	});
});

describe("reloadForSignIn", () => {
	const reload = vi.fn();
	const assign = vi.fn();
	beforeEach(() => {
		sessionStorage.clear();
		vi.stubGlobal("location", { ...window.location, reload, assign });
	});
	afterEach(() => {
		vi.unstubAllGlobals();
		reload.mockReset();
		assign.mockReset();
	});

	it("reloads once, then declines within the window", () => {
		expect(reloadForSignIn(undefined, 1_000_000)).toBe(true);
		expect(reloadForSignIn(undefined, 1_005_000)).toBe(false);
		expect(reload).toHaveBeenCalledTimes(1);
	});

	it("reloads again once the window has passed", () => {
		expect(reloadForSignIn(undefined, 1_000_000)).toBe(true);
		expect(reloadForSignIn(undefined, 1_011_000)).toBe(true);
		expect(reload).toHaveBeenCalledTimes(2);
	});

	it("navigates to a sign-in path instead of reloading", () => {
		expect(reloadForSignIn("/auth/access?redirect=%2F", 1_000_000)).toBe(true);
		expect(assign).toHaveBeenCalledWith("/auth/access?redirect=%2F");
		expect(reload).not.toHaveBeenCalled();
	});
});
