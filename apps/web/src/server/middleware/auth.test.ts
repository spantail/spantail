import type { TokenScope } from "@spantail/core";
import { expect, it } from "vitest";

import {
	apiJson,
	appFetch,
	defaultTemplateId,
	issueAccessToken,
	signUpUser,
} from "../../../test/helpers";

async function mintToken(
	userEmail: string,
	scopes: TokenScope[],
): Promise<string> {
	return issueAccessToken(await signInCookie(userEmail), scopes);
}

const cookies = new Map<string, string>();
async function signInCookie(email: string): Promise<string> {
	const existing = cookies.get(email);
	if (existing) return existing;
	const cookie = await signUpUser(email.split("@")[0] ?? "user", email);
	cookies.set(email, cookie);
	return cookie;
}

async function bearerGet(path: string, token: string) {
	return appFetch(path, { headers: { authorization: `Bearer ${token}` } });
}

async function bearerJson(
	method: "POST" | "PATCH",
	path: string,
	body: unknown,
	token: string,
) {
	return appFetch(path, {
		method,
		headers: {
			authorization: `Bearer ${token}`,
			"content-type": "application/json",
		},
		body: JSON.stringify(body),
	});
}

it("authenticates valid tokens and rejects unknown ones", async () => {
	cookies.clear();
	const token = await mintToken("alice@example.com", ["read"]);

	const ok = await bearerGet("/api/v2/me", token);
	expect(ok.status).toBe(200);
	const me = (await ok.json()) as { user: { email: string } };
	expect(me.user.email).toBe("alice@example.com");

	const unknown = await bearerGet("/api/v2/me", "garbage");
	expect(unknown.status).toBe(401);
	const unknownError = await unknown.json();

	// A retired personal API token is just another unknown credential.
	const pat = await bearerGet(
		"/api/v2/me",
		"spantail_pat_invalidinvalidinvalidinvalidinvalidinv",
	);
	expect(pat.status).toBe(401);
	expect(await pat.json()).toEqual(unknownError);
});

it("serves no personal API token routes", async () => {
	cookies.clear();
	const cookie = await signInCookie("alice@example.com");
	expect(
		(await appFetch("/api/v2/tokens", { headers: { cookie } })).status,
	).toBe(404);
	expect(
		(
			await apiJson(
				"POST",
				"/api/v2/tokens",
				{ name: "x", scopes: ["read"] },
				cookie,
			)
		).status,
	).toBe(404);
});

it("enforces the scope matrix", async () => {
	cookies.clear();
	const adminCookie = await signInCookie("admin@example.com");
	const ws = (await (
		await apiJson(
			"POST",
			"/api/v2/workspaces",
			{ slug: "acme", name: "Acme" },
			adminCookie,
		)
	).json()) as { id: string };
	const project = (await (
		await apiJson(
			"POST",
			`/api/v2/workspaces/${ws.id}/projects`,
			{ slug: "p", name: "P" },
			adminCookie,
		)
	).json()) as { id: string };

	const readToken = await mintToken("admin@example.com", ["read"]);
	const writeToken = await mintToken("admin@example.com", ["read", "write"]);

	// read scope: GETs pass, mutations fail with insufficient_scope.
	expect(
		(await bearerGet(`/api/v2/work-entries?workspaceId=${ws.id}`, readToken))
			.status,
	).toBe(200);
	const denied = await bearerJson(
		"POST",
		"/api/v2/work-entries",
		{
			workspaceId: ws.id,
			projectId: project.id,
			durationMinutes: 5,
			description: "x",
		},
		readToken,
	);
	expect(denied.status).toBe(403);
	expect(
		((await denied.json()) as { error: { code: string } }).error.code,
	).toBe("insufficient_scope");

	// write scope: entry mutations pass, workspace admin operations fail.
	const created = await bearerJson(
		"POST",
		"/api/v2/work-entries",
		{
			workspaceId: ws.id,
			projectId: project.id,
			durationMinutes: 30,
			description: "via token",
		},
		writeToken,
	);
	expect(created.status).toBe(201);

	const wsDenied = await bearerJson(
		"POST",
		"/api/v2/workspaces",
		{ slug: "other", name: "Other" },
		writeToken,
	);
	expect(wsDenied.status).toBe(403);
	expect(
		((await wsDenied.json()) as { error: { code: string } }).error.code,
	).toBe("insufficient_scope");

	// reports: read scope can list but neither create nor edit.
	expect((await bearerGet("/api/v2/reports", readToken)).status).toBe(200);
	const reportInput = {
		name: "Daily",
		templateId: await defaultTemplateId(adminCookie),
		filters: { workspaceIds: [ws.id], dateRange: "today" },
	};
	const reportDenied = await bearerJson(
		"POST",
		"/api/v2/reports",
		reportInput,
		readToken,
	);
	expect(reportDenied.status).toBe(403);
	expect(
		((await reportDenied.json()) as { error: { code: string } }).error.code,
	).toBe("insufficient_scope");

	const report = (await (
		await bearerJson("POST", "/api/v2/reports", reportInput, writeToken)
	).json()) as { id: string };
	const editDenied = await bearerJson(
		"PATCH",
		`/api/v2/reports/${report.id}`,
		{ name: "Renamed" },
		readToken,
	);
	expect(editDenied.status).toBe(403);
	expect(
		((await editDenied.json()) as { error: { code: string } }).error.code,
	).toBe("insufficient_scope");
	expect(
		(
			await bearerJson(
				"PATCH",
				`/api/v2/reports/${report.id}`,
				{ ...reportInput, name: "Renamed" },
				writeToken,
			)
		).status,
	).toBe(200);
});
