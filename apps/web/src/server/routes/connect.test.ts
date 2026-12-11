import { env } from "cloudflare:workers";
import type { ApproveCredentialInput, ConnectStart } from "@spantail/core";
import { createDb, updateUser } from "@spantail/db";
import { expect, it } from "vitest";

import {
	apiGet,
	apiJson,
	appFetch,
	issueIngestToken,
	signUpUser,
} from "../../../test/helpers";

async function start(body: unknown): Promise<ConnectStart> {
	const res = await apiJson("POST", "/api/v2/connect", body);
	expect(res.status).toBe(201);
	return (await res.json()) as ConnectStart;
}

function poll(deviceCode: string) {
	return apiJson("POST", "/api/v2/connect/token", { deviceCode });
}

/** The approval form's defaults: read and write, and access to everything. */
const DEFAULT_APPROVAL: ApproveCredentialInput = {
	scopes: ["read", "write"],
	access: { mode: "all" },
};

function decide(
	userCode: string,
	action: "approve" | "deny",
	cookie: string,
	approval: ApproveCredentialInput = DEFAULT_APPROVAL,
) {
	return apiJson(
		"POST",
		`/api/v2/connect/requests/${userCode}/${action}`,
		action === "approve" ? approval : undefined,
		cookie,
	);
}

function check(token: string) {
	return appFetch("/api/v2/connection", {
		headers: { authorization: `Bearer ${token}` },
	});
}

function bearer(token: string, path: string, init: RequestInit = {}) {
	return appFetch(path, {
		...init,
		headers: {
			authorization: `Bearer ${token}`,
			"content-type": "application/json",
		},
	});
}

type Connected = {
	status: "connected";
	ingestToken: string;
	apiToken: string;
	machineName: string;
	user: { id: string; name: string };
};

/** Signs a machine in for the cookie's user, start to finish. */
async function signIn(
	cookie: string,
	machineName = "laptop",
	currentToken?: string,
	approval: ApproveCredentialInput = DEFAULT_APPROVAL,
): Promise<Connected> {
	const req = await start({
		machineName,
		...(currentToken ? { currentToken } : {}),
	});
	expect((await decide(req.userCode, "approve", cookie, approval)).status).toBe(
		204,
	);
	const res = await poll(req.deviceCode);
	expect(res.status).toBe(200);
	return (await res.json()) as Connected;
}

it("connects a machine: start, approve in the browser, receive the token once", async () => {
	const ada = await signUpUser("ada", "ada@example.com");
	const req = await start({ machineName: "ada-mac" });
	expect(req.userCode).toMatch(/^[A-Z]{4}-[A-Z]{4}$/);
	expect(req.verificationUri).toBe("https://example.com/connect");
	expect(req.verificationUriComplete).toBe(
		`https://example.com/connect?code=${req.userCode}`,
	);

	expect(await (await poll(req.deviceCode)).json()).toEqual({
		status: "pending",
	});

	// The approval page reads the request, accepting the code as typed.
	const typed = req.userCode.toLowerCase().replace("-", " ");
	const shown = await apiGet(`/api/v2/connect/requests/${typed}`, ada);
	expect(shown.status).toBe(200);
	expect(await shown.json()).toMatchObject({
		userCode: req.userCode,
		machineName: "ada-mac",
	});

	expect((await decide(req.userCode, "approve", ada)).status).toBe(204);

	const res = await poll(req.deviceCode);
	expect(res.status).toBe(200);
	const body = (await res.json()) as Connected;
	expect(body).toMatchObject({
		status: "connected",
		machineName: "ada-mac",
		user: { name: "ada" },
	});
	expect(body.ingestToken).toMatch(/^spantail_uit_[A-Za-z0-9_-]{43}$/);
	expect(body.apiToken).toMatch(/^spantail_dat_[A-Za-z0-9_-]{43}$/);
	expect((await check(body.ingestToken)).status).toBe(200);
	expect((await bearer(body.apiToken, "/api/v2/me")).status).toBe(200);

	// One sign-in is one signed-in device.
	const list = (await (await apiGet("/api/v2/ingest-tokens", ada)).json()) as {
		machineName: string;
	}[];
	expect(list.map((device) => device.machineName)).toEqual(["ada-mac"]);
	expect(JSON.stringify(list)).not.toContain("Hash");

	// The credentials are handed out exactly once.
	expect((await poll(req.deviceCode)).status).toBe(404);
	expect((await decide(req.userCode, "approve", ada)).status).toBe(404);
});

it("tells the client when the user denies the request", async () => {
	const ada = await signUpUser("ada", "ada@example.com");
	const req = await start({ machineName: "box" });
	expect((await decide(req.userCode, "deny", ada)).status).toBe(204);
	expect((await poll(req.deviceCode)).status).toBe(403);
	expect((await poll(req.deviceCode)).status).toBe(404);
});

it("requires a browser session to read or approve a request", async () => {
	const ada = await signUpUser("ada", "ada@example.com");
	const req = await start({ machineName: "box" });
	expect(
		(await apiGet(`/api/v2/connect/requests/${req.userCode}`)).status,
	).toBe(401);
	expect(
		(
			await apiJson(
				"POST",
				`/api/v2/connect/requests/${req.userCode}/approve`,
				undefined,
			)
		).status,
	).toBe(401);
	// An ingest token cannot approve another machine.
	const { token } = await issueIngestToken(ada);
	const res = await appFetch(
		`/api/v2/connect/requests/${req.userCode}/approve`,
		{ method: "POST", headers: { authorization: `Bearer ${token}` } },
	);
	expect(res.status).toBe(403);
});

it("answers 404 for an unknown device code or user code", async () => {
	const ada = await signUpUser("ada", "ada@example.com");
	expect((await poll("spantail_dc_unknown")).status).toBe(404);
	expect((await apiGet("/api/v2/connect/requests/BCDF-GHJK", ada)).status).toBe(
		404,
	);
	expect((await apiGet("/api/v2/connect/requests/nope", ada)).status).toBe(404);
});

it("replaces the token a reconnecting machine presents", async () => {
	const ada = await signUpUser("ada", "ada@example.com");
	const old = await issueIngestToken(ada, "ada-mac");
	const other = await issueIngestToken(ada, "ada-server");

	const req = await start({ machineName: "ada-mac", currentToken: old.token });
	await decide(req.userCode, "approve", ada);
	const { ingestToken: token } = (await (
		await poll(req.deviceCode)
	).json()) as Connected;

	expect((await check(old.token)).status).toBe(401);
	expect((await check(other.token)).status).toBe(200);
	expect((await check(token)).status).toBe(200);
	const list = (await (await apiGet("/api/v2/ingest-tokens", ada)).json()) as {
		machineName: string;
	}[];
	expect(list.map((t) => t.machineName).sort()).toEqual([
		"ada-mac",
		"ada-server",
	]);
});

it("keeps an earlier token when the client presents none", async () => {
	const ada = await signUpUser("ada", "ada@example.com");
	const old = await issueIngestToken(ada, "ada-mac");
	const req = await start({ machineName: "ada-mac" });
	await decide(req.userCode, "approve", ada);
	await poll(req.deviceCode);
	expect((await check(old.token)).status).toBe(200);
});

it("never revokes another user's token presented by a client", async () => {
	await signUpUser("admin", "admin@example.com");
	const ada = await signUpUser("ada", "ada@example.com");
	const bob = await signUpUser("bob", "bob@example.com");
	const adaToken = await issueIngestToken(ada);
	const req = await start({ machineName: "x", currentToken: adaToken.token });
	await decide(req.userCode, "approve", bob);
	expect((await poll(req.deviceCode)).status).toBe(200);
	expect((await check(adaToken.token)).status).toBe(200);
});

it("validates the machine name", async () => {
	expect(
		(await apiJson("POST", "/api/v2/connect", { machineName: "" })).status,
	).toBe(400);
	expect(
		(await apiJson("POST", "/api/v2/connect", { machineName: "x".repeat(101) }))
			.status,
	).toBe(400);
});

it("replaces both credentials when a machine signs in again", async () => {
	const ada = await signUpUser("ada", "ada@example.com");
	const first = await signIn(ada, "ada-mac");
	const second = await signIn(ada, "ada-mac", first.ingestToken);

	expect((await check(first.ingestToken)).status).toBe(401);
	expect((await bearer(first.apiToken, "/api/v2/me")).status).toBe(401);
	expect((await bearer(second.apiToken, "/api/v2/me")).status).toBe(200);
});

it("keeps each credential to its own use", async () => {
	const ada = await signUpUser("ada", "ada@example.com");
	const device = await signIn(ada);

	// The ingest token reads nothing; the API token is not an ingest token.
	expect((await bearer(device.ingestToken, "/api/v2/me")).status).toBe(403);
	expect((await check(device.apiToken)).status).toBe(401);

	// The API token acts as the user, within read and write.
	const me = (await (await bearer(device.apiToken, "/api/v2/me")).json()) as {
		user: { name: string };
	};
	expect(me.user.name).toBe("ada");
	expect((await bearer(device.apiToken, "/api/v2/workspaces")).status).toBe(
		200,
	);
	// Never admin, even for the instance admin who approved it.
	const created = await bearer(device.apiToken, "/api/v2/workspaces", {
		method: "POST",
		body: JSON.stringify({ name: "New", slug: "new" }),
	});
	expect(created.status).toBe(403);
});

it("lets a device's API token neither manage devices nor approve a sign-in", async () => {
	const ada = await signUpUser("ada", "ada@example.com");
	const device = await signIn(ada);
	const [row] = (await (await apiGet("/api/v2/ingest-tokens", ada)).json()) as {
		id: string;
	}[];

	expect((await bearer(device.apiToken, "/api/v2/ingest-tokens")).status).toBe(
		403,
	);
	const revoke = await bearer(
		device.apiToken,
		`/api/v2/ingest-tokens/${row?.id}`,
		{ method: "DELETE" },
	);
	expect(revoke.status).toBe(403);
	const issue = await bearer(device.apiToken, "/api/v2/ingest-tokens", {
		method: "POST",
		body: JSON.stringify({ name: "ci" }),
	});
	expect(issue.status).toBe(403);

	const req = await start({ machineName: "other" });
	const approve = await bearer(
		device.apiToken,
		`/api/v2/connect/requests/${req.userCode}/approve`,
		{ method: "POST" },
	);
	expect(approve.status).toBe(403);
	expect((await check(device.ingestToken)).status).toBe(200);
});

it("keeps a device's tokens off the remote MCP endpoint", async () => {
	const ada = await signUpUser("ada", "ada@example.com");
	const device = await signIn(ada);

	for (const token of [device.apiToken, device.ingestToken]) {
		const res = await appFetch("/mcp", {
			method: "POST",
			headers: {
				authorization: `Bearer ${token}`,
				"content-type": "application/json",
				accept: "application/json, text/event-stream",
			},
			body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
		});
		expect(res.status).toBe(401);
		const challenge = res.headers.get("www-authenticate") ?? "";
		expect(challenge).toContain('error="invalid_token"');
		expect(challenge).toContain(
			'resource_metadata="https://example.com/.well-known/oauth-protected-resource/mcp"',
		);
	}
	// The API token still works on the REST API.
	expect((await bearer(device.apiToken, "/api/v2/me")).status).toBe(200);
});

it("stops both credentials when the device is revoked", async () => {
	const ada = await signUpUser("ada", "ada@example.com");
	const device = await signIn(ada);
	const [row] = (await (await apiGet("/api/v2/ingest-tokens", ada)).json()) as {
		id: string;
	}[];
	const revoke = await apiJson(
		"DELETE",
		`/api/v2/ingest-tokens/${row?.id}`,
		undefined,
		ada,
	);
	expect(revoke.status).toBe(204);
	expect((await check(device.ingestToken)).status).toBe(401);
	expect((await bearer(device.apiToken, "/api/v2/me")).status).toBe(401);
});

it("stops both credentials when the machine signs out", async () => {
	const ada = await signUpUser("ada", "ada@example.com");
	const device = await signIn(ada);
	const out = await bearer(device.ingestToken, "/api/v2/connection", {
		method: "DELETE",
	});
	expect(out.status).toBe(204);
	expect((await bearer(device.apiToken, "/api/v2/me")).status).toBe(401);
});

it("locks a disabled user out of both credentials at once", async () => {
	const ada = await signUpUser("ada", "ada@example.com");
	const device = await signIn(ada);
	await updateUser(createDb(env.DB), device.user.id, { disabled: true });
	expect((await check(device.ingestToken)).status).toBe(401);
	expect((await bearer(device.apiToken, "/api/v2/me")).status).toBe(401);
});
