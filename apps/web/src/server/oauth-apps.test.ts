import type { CredentialAccessInput } from "@spantail/core";
import { expect, it } from "vitest";
import {
	apiGet,
	apiJson,
	appFetch,
	BASE,
	signUpUser,
} from "../../test/helpers";

const API_RESOURCE = `${BASE}/api/v2`;
const REDIRECT_URI = "https://app.example/callback";
const DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";

interface App {
	clientId: string;
	name: string;
	kind: "server" | "script";
	scopes: string[];
	approvalCount: number;
	clientSecret?: string | null;
}

interface Tokens {
	access_token: string;
	refresh_token?: string;
	scope: string;
}

async function register(
	cookie: string,
	input: Record<string, unknown>,
): Promise<App> {
	const res = await apiJson("POST", "/api/v2/oauth-apps", input, cookie);
	expect(res.status).toBe(201);
	return (await res.json()) as App;
}

function registerServerApp(cookie: string, scopes = ["read", "write"]) {
	return register(cookie, {
		name: "Reporting bot",
		kind: "server",
		redirectUris: [REDIRECT_URI],
		scopes,
	});
}

function registerScriptApp(cookie: string, scopes = ["read", "write"]) {
	return register(cookie, { name: "Nightly export", kind: "script", scopes });
}

function base64url(bytes: Uint8Array): string {
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary)
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replace(/=+$/, "");
}

function basic(clientId: string, secret: string): string {
	return `Basic ${btoa(`${encodeURIComponent(clientId)}:${encodeURIComponent(secret)}`)}`;
}

function token(
	body: Record<string, string>,
	headers: Record<string, string> = {},
) {
	return appFetch("/api/auth/oauth2/token", {
		method: "POST",
		headers: {
			"content-type": "application/x-www-form-urlencoded",
			...headers,
		},
		body: new URLSearchParams(body),
	});
}

/** A server app's authorization code flow with PKCE, approved by `cookie`. */
async function authorizeServerApp(
	cookie: string,
	app: App,
	options: {
		scope?: string;
		accept?: string;
		access?: CredentialAccessInput;
	} = {},
): Promise<Tokens> {
	const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
	const challenge = base64url(
		new Uint8Array(
			await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
		),
	);
	const query = new URLSearchParams({
		response_type: "code",
		client_id: app.clientId,
		redirect_uri: REDIRECT_URI,
		scope: options.scope ?? "read write offline_access",
		state: "s",
		code_challenge: challenge,
		code_challenge_method: "S256",
		resource: API_RESOURCE,
	});
	const start = await appFetch(`/api/auth/oauth2/authorize?${query}`, {
		headers: { cookie },
		redirect: "manual",
	});
	expect(start.status).toBe(302);
	const consentUrl = new URL(start.headers.get("location") ?? "", BASE);
	expect(consentUrl.pathname).toBe("/consent");
	const consent = await appFetch("/api/auth/oauth2/consent", {
		method: "POST",
		headers: { cookie, origin: BASE, "content-type": "application/json" },
		body: JSON.stringify({
			accept: true,
			...(options.accept ? { scope: options.accept } : {}),
			access: options.access ?? { mode: "all" },
			oauth_query: consentUrl.search.slice(1),
		}),
	});
	expect(consent.status).toBe(200);
	const { url } = (await consent.json()) as { url: string };
	const code = new URL(url).searchParams.get("code");
	if (!code) throw new Error("no authorization code");

	const res = await token(
		{
			grant_type: "authorization_code",
			code,
			redirect_uri: REDIRECT_URI,
			code_verifier: verifier,
			resource: API_RESOURCE,
		},
		{ authorization: basic(app.clientId, app.clientSecret ?? "") },
	);
	expect(res.status).toBe(200);
	return (await res.json()) as Tokens;
}

/**
 * A script app's device authorization grant: the app asks for a code, the
 * person enters it on the verification page and approves (`accept`: the
 * scopes they approve), and the app exchanges the device code.
 */
async function authorizeScriptApp(
	cookie: string,
	app: App,
	options: {
		scope?: string;
		accept?: string;
		access?: CredentialAccessInput;
	} = {},
): Promise<Tokens> {
	const start = await appFetch("/api/auth/device/code", {
		method: "POST",
		headers: { "content-type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			client_id: app.clientId,
			scope: options.scope ?? "read write offline_access",
			resource: API_RESOURCE,
		}),
	});
	expect(start.status).toBe(200);
	const device = (await start.json()) as {
		device_code: string;
		user_code: string;
		verification_uri: string;
	};
	expect(device.verification_uri).toBe(`${BASE}/device`);

	// Opening the code signed in claims it for the person.
	const verify = await apiGet(
		`/api/auth/device?user_code=${device.user_code}`,
		cookie,
	);
	expect(verify.status).toBe(200);
	expect(await verify.json()).toMatchObject({ client_id: app.clientId });

	const approve = await appFetch("/api/auth/device/approve", {
		method: "POST",
		headers: { cookie, origin: BASE, "content-type": "application/json" },
		body: JSON.stringify({
			userCode: device.user_code,
			...(options.accept ? { scope: options.accept } : {}),
			access: options.access ?? { mode: "all" },
		}),
	});
	expect(approve.status).toBe(200);

	const res = await token({
		grant_type: DEVICE_GRANT,
		device_code: device.device_code,
		client_id: app.clientId,
	});
	expect(res.status).toBe(200);
	return (await res.json()) as Tokens;
}

function me(accessToken: string) {
	return appFetch("/api/v2/me", {
		headers: { authorization: `Bearer ${accessToken}` },
	});
}

function mcpInitialize(accessToken: string) {
	return appFetch("/mcp", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			accept: "application/json, text/event-stream",
			"mcp-protocol-version": "2025-11-25",
			authorization: `Bearer ${accessToken}`,
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method: "initialize",
			params: {
				protocolVersion: "2025-11-25",
				capabilities: {},
				clientInfo: { name: "test", version: "0" },
			},
		}),
	});
}

it("lets only an instance admin register, list, rotate, and delete apps", async () => {
	const admin = await signUpUser("Admin", "admin@example.com");
	const member = await signUpUser("Member", "member@example.com");

	const server = await registerServerApp(admin);
	expect(server).toMatchObject({
		name: "Reporting bot",
		kind: "server",
		scopes: ["read", "write"],
		approvalCount: 0,
	});
	expect(server.clientSecret).toMatch(/^spantail_ocs_/);
	const script = await registerScriptApp(admin);
	expect(script).toMatchObject({ kind: "script", clientSecret: null });

	// The list never carries a secret.
	const listed = (await (
		await apiGet("/api/v2/oauth-apps", admin)
	).json()) as App[];
	expect(listed.map((app) => app.clientId).sort()).toEqual(
		[server.clientId, script.clientId].sort(),
	);
	expect(listed.every((app) => !("clientSecret" in app))).toBe(true);

	// Nobody else can do any of it.
	expect((await apiGet("/api/v2/oauth-apps", member)).status).toBe(403);
	expect(
		(
			await apiJson(
				"POST",
				"/api/v2/oauth-apps",
				{ name: "x", kind: "script", scopes: ["read"] },
				member,
			)
		).status,
	).toBe(403);
	expect(
		(
			await apiJson(
				"POST",
				`/api/v2/oauth-apps/${server.clientId}/secret`,
				{},
				member,
			)
		).status,
	).toBe(403);
	expect(
		(
			await apiJson(
				"DELETE",
				`/api/v2/oauth-apps/${server.clientId}`,
				{},
				member,
			)
		).status,
	).toBe(403);
	// The provider's own client endpoints are not served, even to an admin.
	const direct = await appFetch("/api/auth/oauth2/create-client", {
		method: "POST",
		headers: {
			cookie: admin,
			origin: BASE,
			"content-type": "application/json",
		},
		body: JSON.stringify({ redirect_uris: [REDIRECT_URI] }),
	});
	expect(direct.status).toBe(404);

	// A server app needs a redirect URL; a script app takes none.
	expect(
		(
			await apiJson(
				"POST",
				"/api/v2/oauth-apps",
				{ name: "x", kind: "server", scopes: ["read"] },
				admin,
			)
		).status,
	).toBe(400);

	const rotated = await apiJson(
		"POST",
		`/api/v2/oauth-apps/${server.clientId}/secret`,
		{},
		admin,
	);
	expect(rotated.status).toBe(200);
	const { clientSecret } = (await rotated.json()) as { clientSecret: string };
	expect(clientSecret).toMatch(/^spantail_ocs_/);
	expect(clientSecret).not.toBe(server.clientSecret);

	expect(
		(
			await apiJson(
				"DELETE",
				`/api/v2/oauth-apps/${script.clientId}`,
				{},
				admin,
			)
		).status,
	).toBe(204);
	const after = (await (
		await apiGet("/api/v2/oauth-apps", admin)
	).json()) as App[];
	expect(after.map((app) => app.clientId)).toEqual([server.clientId]);
});

it("lets a server app call /api/v2 as the approving person, within the approved scopes", async () => {
	const admin = await signUpUser("Admin", "admin@example.com");
	const member = await signUpUser("Member", "member@example.com");
	const app = await registerServerApp(admin, ["read", "write", "admin"]);

	const tokens = await authorizeServerApp(member, app, {
		scope: "read write admin offline_access",
		accept: "read write offline_access",
	});
	expect(tokens.access_token).toMatch(/^spantail_oat_/);
	expect(tokens.refresh_token).toMatch(/^spantail_ort_/);

	const res = await me(tokens.access_token);
	expect(res.status).toBe(200);
	expect(((await res.json()) as { user: { email: string } }).user.email).toBe(
		"member@example.com",
	);
	// `admin` was not approved.
	const create = await appFetch("/api/v2/workspaces", {
		method: "POST",
		headers: {
			authorization: `Bearer ${tokens.access_token}`,
			"content-type": "application/json",
		},
		body: JSON.stringify({ slug: "acme", name: "Acme" }),
	});
	expect(create.status).toBe(403);

	// A token bound to /api/v2 is not an MCP credential.
	expect((await mcpInitialize(tokens.access_token)).status).toBe(401);

	// The approval is listed with the person's signed-in devices, and counted.
	const connected = (await (
		await apiGet("/api/v2/connected-apps", member)
	).json()) as Array<{ name: string; clientHost: string | null }>;
	expect(connected).toEqual([
		expect.objectContaining({ name: "Reporting bot", clientHost: null }),
	]);
	const [listed] = (await (
		await apiGet("/api/v2/oauth-apps", admin)
	).json()) as App[];
	expect(listed?.approvalCount).toBe(1);
});

it("refuses a server app's old secret once a new one is issued", async () => {
	const admin = await signUpUser("Admin", "admin@example.com");
	const app = await registerServerApp(admin);
	const tokens = await authorizeServerApp(admin, app);

	const rotated = await apiJson(
		"POST",
		`/api/v2/oauth-apps/${app.clientId}/secret`,
		{},
		admin,
	);
	const { clientSecret } = (await rotated.json()) as { clientSecret: string };

	const refresh = (secret: string, refreshToken: string) =>
		token(
			{
				grant_type: "refresh_token",
				refresh_token: refreshToken,
				resource: API_RESOURCE,
			},
			{ authorization: basic(app.clientId, secret) },
		);
	expect(
		(await refresh(app.clientSecret ?? "", tokens.refresh_token ?? "")).status,
	).toBe(401);
	const next = await refresh(clientSecret, tokens.refresh_token ?? "");
	expect(next.status).toBe(200);
	expect((await me(((await next.json()) as Tokens).access_token)).status).toBe(
		200,
	);
});

it("lets a script app sign in with the device authorization grant", async () => {
	const admin = await signUpUser("Admin", "admin@example.com");
	const member = await signUpUser("Member", "member@example.com");
	const app = await registerScriptApp(admin);

	const tokens = await authorizeScriptApp(member, app, {
		accept: "read offline_access",
	});
	expect(tokens.scope.split(" ").sort()).toEqual(["offline_access", "read"]);
	expect(tokens.refresh_token).toMatch(/^spantail_ort_/);
	expect((await me(tokens.access_token)).status).toBe(200);
	expect((await mcpInitialize(tokens.access_token)).status).toBe(401);

	const connected = (await (
		await apiGet("/api/v2/connected-apps", member)
	).json()) as Array<{ id: string; name: string; scopes: string[] }>;
	expect(connected).toEqual([
		expect.objectContaining({ name: "Nightly export", scopes: ["read"] }),
	]);

	// Revoking the approval stops the app at once.
	const revoked = await appFetch(`/api/v2/connected-apps/${connected[0]?.id}`, {
		method: "DELETE",
		headers: { cookie: member },
	});
	expect(revoked.status).toBe(204);
	expect((await me(tokens.access_token)).status).toBe(401);
});

it("refuses a device approval wider than the request, and a device grant for an unregistered client", async () => {
	const admin = await signUpUser("Admin", "admin@example.com");
	const app = await registerScriptApp(admin);

	const start = await appFetch("/api/auth/device/code", {
		method: "POST",
		headers: { "content-type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			client_id: app.clientId,
			scope: "read",
			resource: API_RESOURCE,
		}),
	});
	const { user_code } = (await start.json()) as { user_code: string };
	await apiGet(`/api/auth/device?user_code=${user_code}`, admin);
	const approve = await appFetch("/api/auth/device/approve", {
		method: "POST",
		headers: {
			cookie: admin,
			origin: BASE,
			"content-type": "application/json",
		},
		body: JSON.stringify({
			userCode: user_code,
			scope: "read write",
			access: { mode: "all" },
		}),
	});
	expect(approve.status).toBe(400);

	const unknown = await appFetch("/api/auth/device/code", {
		method: "POST",
		headers: { "content-type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({ client_id: "not-an-app", scope: "read" }),
	});
	expect(unknown.status).toBe(400);
});

it("stops every token of an app when it is deleted, or when its user is disabled", async () => {
	const admin = await signUpUser("Admin", "admin@example.com");
	const member = await signUpUser("Member", "member@example.com");
	const server = await registerServerApp(admin);
	const script = await registerScriptApp(admin);
	const serverTokens = await authorizeServerApp(member, server);
	const scriptTokens = await authorizeScriptApp(member, script);
	expect((await me(serverTokens.access_token)).status).toBe(200);

	expect(
		(
			await apiJson(
				"DELETE",
				`/api/v2/oauth-apps/${server.clientId}`,
				{},
				admin,
			)
		).status,
	).toBe(204);
	expect((await me(serverTokens.access_token)).status).toBe(401);
	const connected = (await (
		await apiGet("/api/v2/connected-apps", member)
	).json()) as Array<{ name: string }>;
	expect(connected.map((app) => app.name)).toEqual(["Nightly export"]);

	const users = (await (await apiGet("/api/v2/users", admin)).json()) as {
		id: string;
		email: string;
	}[];
	const memberId = users.find((u) => u.email === "member@example.com")?.id;
	await apiJson(
		"PATCH",
		`/api/v2/users/${memberId}`,
		{ disabled: true },
		admin,
	);
	expect((await me(scriptTokens.access_token)).status).toBe(401);
});
