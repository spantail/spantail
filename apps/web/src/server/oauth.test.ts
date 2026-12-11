import type { CredentialAccessInput } from "@spantail/core";
import { type Database, schema } from "@spantail/db";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	apiGet,
	apiJson,
	appFetch,
	BASE,
	signUpUser,
} from "../../test/helpers";
import { oauthServerPlugins } from "./lib/oauth-server";

// An MCP client that identifies itself with a Client ID Metadata Document.
const CLIENT_ID = "https://client.example/oauth/metadata.json";
const REDIRECT_URI = "https://client.example/callback";
const RESOURCE = `${BASE}/mcp`;
const MCP_HEADERS = {
	"content-type": "application/json",
	accept: "application/json, text/event-stream",
	"mcp-protocol-version": "2025-11-25",
};

const realFetch = globalThis.fetch;

beforeEach(() => {
	// The authorization server fetches the client's metadata document; answer
	// it here instead of the network.
	vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
		const url = input instanceof Request ? input.url : String(input);
		if (url === CLIENT_ID) {
			return Response.json(
				{
					client_id: CLIENT_ID,
					client_name: "Example MCP Client",
					redirect_uris: [REDIRECT_URI],
					token_endpoint_auth_method: "none",
					grant_types: ["authorization_code", "refresh_token"],
					response_types: ["code"],
				},
				{ headers: { "cache-control": "max-age=3600" } },
			);
		}
		return realFetch(input, init);
	});
});

afterEach(() => {
	vi.restoreAllMocks();
});

function base64url(bytes: Uint8Array): string {
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary)
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replace(/=+$/, "");
}

async function pkce() {
	const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
	const digest = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(verifier),
	);
	return { verifier, challenge: base64url(new Uint8Array(digest)) };
}

interface Tokens {
	access_token: string;
	refresh_token?: string;
	scope: string;
	expires_in: number;
}

/**
 * Drives the authorization-code flow an MCP client runs: authorize (signed
 * in), consent, and the token exchange. `accept` is the scope the person
 * approves on the consent screen (default: everything asked for).
 */
async function authorize(
	cookie: string,
	options: {
		scope?: string;
		accept?: string;
		access?: CredentialAccessInput;
	} = {},
): Promise<Tokens> {
	const { verifier, challenge } = await pkce();
	const query = new URLSearchParams({
		response_type: "code",
		client_id: CLIENT_ID,
		redirect_uri: REDIRECT_URI,
		scope: options.scope ?? "read write offline_access",
		state: "state-1",
		code_challenge: challenge,
		code_challenge_method: "S256",
		resource: RESOURCE,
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
	const callback = new URL(url);
	expect(callback.origin + callback.pathname).toBe(REDIRECT_URI);
	expect(callback.searchParams.get("state")).toBe("state-1");
	const code = callback.searchParams.get("code");
	if (!code) throw new Error("no authorization code");

	const token = await appFetch("/api/auth/oauth2/token", {
		method: "POST",
		headers: { "content-type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			grant_type: "authorization_code",
			code,
			redirect_uri: REDIRECT_URI,
			client_id: CLIENT_ID,
			code_verifier: verifier,
			resource: RESOURCE,
		}),
	});
	expect(token.status).toBe(200);
	return (await token.json()) as Tokens;
}

function mcp(token: string | null, body: unknown) {
	return appFetch("/mcp", {
		method: "POST",
		headers: {
			...MCP_HEADERS,
			...(token ? { authorization: `Bearer ${token}` } : {}),
		},
		body: JSON.stringify(body),
	});
}

const INITIALIZE = {
	jsonrpc: "2.0",
	id: 1,
	method: "initialize",
	params: {
		protocolVersion: "2025-11-25",
		capabilities: {},
		clientInfo: { name: "test", version: "0" },
	},
};

function callTool(name: string, args: Record<string, unknown> = {}) {
	return {
		jsonrpc: "2.0",
		id: 2,
		method: "tools/call",
		params: { name, arguments: args },
	};
}

async function toolResult(res: Response) {
	expect(res.status).toBe(200);
	const payload = (await res.json()) as {
		result: { isError?: boolean; content: Array<{ text: string }> };
	};
	return payload.result;
}

async function refresh(refreshToken: string) {
	return appFetch("/api/auth/oauth2/token", {
		method: "POST",
		headers: { "content-type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			grant_type: "refresh_token",
			refresh_token: refreshToken,
			client_id: CLIENT_ID,
			resource: RESOURCE,
		}),
	});
}

it("has a table column for every field the OAuth plugins store", () => {
	// A Drizzle table carries each column as a property of the same name.
	const tables = schema as unknown as Record<string, object>;
	const models: string[] = [];
	for (const plugin of oauthServerPlugins(BASE, {} as Database)) {
		for (const [model, { fields }] of Object.entries(
			("schema" in plugin ? plugin.schema : undefined) ?? {},
		)) {
			models.push(model);
			const table = tables[model];
			expect(table, model).toBeDefined();
			if (!table) continue;
			for (const field of Object.keys(fields)) {
				expect(field in table, `${model}.${field}`).toBe(true);
			}
		}
	}
	expect(models).toContain("oauthAccessToken");
});

it("answers an unauthenticated /mcp with the MCP authorization challenge", async () => {
	const res = await mcp(null, INITIALIZE);
	expect(res.status).toBe(401);
	const challenge = res.headers.get("www-authenticate") ?? "";
	expect(challenge).toContain(
		`resource_metadata="${BASE}/.well-known/oauth-protected-resource/mcp"`,
	);
	expect(challenge).toContain('scope="read write"');

	const bad = await mcp("spantail_oat_not-a-real-token", INITIALIZE);
	expect(bad.status).toBe(401);
	expect(bad.headers.get("www-authenticate")).toContain(
		'error="invalid_token"',
	);
});

it("serves the discovery documents", async () => {
	const prm = await appFetch("/.well-known/oauth-protected-resource/mcp");
	expect(prm.status).toBe(200);
	const resource = (await prm.json()) as {
		resource: string;
		authorization_servers: string[];
		scopes_supported: string[];
	};
	expect(resource.resource).toBe(RESOURCE);
	expect(resource.scopes_supported).toEqual(["read", "write", "admin"]);
	const [issuer] = resource.authorization_servers;
	expect(issuer).toBe(`${BASE}/api/auth`);

	const as = await appFetch("/.well-known/oauth-authorization-server/api/auth");
	expect(as.status).toBe(200);
	const metadata = (await as.json()) as Record<string, unknown>;
	expect(metadata.issuer).toBe(issuer);
	expect(metadata.token_endpoint).toBe(`${BASE}/api/auth/oauth2/token`);
	expect(metadata.client_id_metadata_document_supported).toBe(true);
	// Dynamic client registration stays off.
	expect(metadata.registration_endpoint).toBeUndefined();
});

it("lets an approved MCP client call tools, only on /mcp", async () => {
	const cookie = await signUpUser("Admin", "admin@example.com");
	await apiJson(
		"POST",
		"/api/v2/workspaces",
		{ slug: "acme", name: "Acme" },
		cookie,
	);
	const tokens = await authorize(cookie);
	expect(tokens.access_token).toMatch(/^spantail_oat_/);
	expect(tokens.refresh_token).toMatch(/^spantail_ort_/);
	expect(tokens.expires_in).toBe(3600);

	expect((await mcp(tokens.access_token, INITIALIZE)).status).toBe(200);
	const listed = await toolResult(
		await mcp(tokens.access_token, callTool("list_workspaces")),
	);
	expect(listed.isError).toBeFalsy();
	expect(listed.content[0]?.text).toContain("acme");

	// A token bound to /mcp is not a REST API credential.
	const direct = await appFetch("/api/v2/me", {
		headers: { authorization: `Bearer ${tokens.access_token}` },
	});
	expect(direct.status).toBe(401);

	// The approval is listed with the signed-in devices.
	const apps = (await (
		await apiGet("/api/v2/connected-apps", cookie)
	).json()) as Array<{
		name: string;
		clientHost: string;
		scopes: string[];
	}>;
	expect(apps).toEqual([
		expect.objectContaining({
			name: "Example MCP Client",
			clientHost: "client.example",
			scopes: ["read", "write"],
		}),
	]);
});

it("keeps a token within the scopes the person approved", async () => {
	const cookie = await signUpUser("Admin", "admin@example.com");
	const tokens = await authorize(cookie, {
		scope: "read write admin offline_access",
		accept: "read offline_access",
	});
	expect(tokens.scope.split(" ").sort()).toEqual(["offline_access", "read"]);

	const write = await toolResult(
		await mcp(
			tokens.access_token,
			callTool("delete_entry", { id: "no-such-entry" }),
		),
	);
	expect(write.isError).toBe(true);
	expect(write.content[0]?.text).toContain("scope");
});

it("records the access the person chose with their grant", async () => {
	const cookie = await signUpUser("Admin", "admin@example.com");
	const workspace = (await (
		await apiJson(
			"POST",
			"/api/v2/workspaces",
			{ slug: "acme", name: "Acme" },
			cookie,
		)
	).json()) as { id: string };
	await authorize(cookie, {
		access: {
			mode: "selected",
			workspaces: [{ workspaceId: workspace.id, projectIds: null }],
		},
	});
	const [app] = (await (
		await apiGet("/api/v2/connected-apps", cookie)
	).json()) as Array<{ access: unknown }>;
	expect(app?.access).toEqual({
		mode: "selected",
		workspaces: [{ workspaceId: workspace.id, name: "Acme", projects: null }],
		reachesNothing: false,
	});
});

it("refuses a consent whose access reaches beyond the person", async () => {
	const cookie = await signUpUser("Admin", "admin@example.com");
	await expect(
		authorize(cookie, {
			access: {
				mode: "selected",
				workspaces: [{ workspaceId: "no-such-workspace", projectIds: null }],
			},
		}),
	).rejects.toThrow();
	expect(await (await apiGet("/api/v2/connected-apps", cookie)).json()).toEqual(
		[],
	);
});

it("stops a client at once when its grant is revoked", async () => {
	const cookie = await signUpUser("Admin", "admin@example.com");
	const tokens = await authorize(cookie);
	const [app] = (await (
		await apiGet("/api/v2/connected-apps", cookie)
	).json()) as Array<{
		id: string;
	}>;
	if (!app) throw new Error("no connected app");

	const revoked = await appFetch(`/api/v2/connected-apps/${app.id}`, {
		method: "DELETE",
		headers: { cookie },
	});
	expect(revoked.status).toBe(204);

	const res = await mcp(tokens.access_token, INITIALIZE);
	expect(res.status).toBe(401);
	expect(res.headers.get("www-authenticate")).toContain("resource_metadata");
	// The refresh token went with the grant.
	expect((await refresh(tokens.refresh_token ?? "")).ok).toBe(false);
	expect(await (await apiGet("/api/v2/connected-apps", cookie)).json()).toEqual(
		[],
	);
});

it("stops a disabled user's clients at once", async () => {
	const admin = await signUpUser("Admin", "admin@example.com");
	const member = await signUpUser("Member", "member@example.com");
	const tokens = await authorize(member);
	const users = (await (await apiGet("/api/v2/users", admin)).json()) as {
		id: string;
		email: string;
	}[];
	const memberId = users.find((u) => u.email === "member@example.com")?.id;
	expect((await mcp(tokens.access_token, INITIALIZE)).status).toBe(200);

	const disabled = await apiJson(
		"PATCH",
		`/api/v2/users/${memberId}`,
		{ disabled: true },
		admin,
	);
	expect(disabled.status).toBe(200);
	expect((await mcp(tokens.access_token, INITIALIZE)).status).toBe(401);
});

it("refreshes an access token while the grant stands", async () => {
	const cookie = await signUpUser("Admin", "admin@example.com");
	const tokens = await authorize(cookie);
	const res = await refresh(tokens.refresh_token ?? "");
	expect(res.status).toBe(200);
	const next = (await res.json()) as Tokens;
	expect(next.access_token).not.toBe(tokens.access_token);
	expect((await mcp(next.access_token, INITIALIZE)).status).toBe(200);
});
