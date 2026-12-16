import { env, exports } from "cloudflare:workers";
import {
	type ApproveCredentialInput,
	type CredentialAccessInput,
	generateUserIngestToken,
	hashToken,
	OAT_PREFIX,
	type TokenScope,
} from "@spantail/core";
import {
	consentAccessWrites,
	createDb,
	createUserIngestToken,
	findUserIngestTokenByHash,
	schema,
} from "@spantail/db";

export const BASE = "https://example.com";

export function appFetch(path: string, init?: RequestInit): Promise<Response> {
	return exports.default.fetch(new Request(`${BASE}${path}`, init));
}

function cookieFromResponse(res: Response): string {
	const setCookie = res.headers.get("set-cookie");
	const cookie = setCookie?.split(";")[0];
	if (!cookie) throw new Error("response did not set a session cookie");
	return cookie;
}

// The first user becomes the instance admin and is the only one allowed to
// sign up publicly; later users are created through the admin API. Remembering
// the bootstrap cookie lets signUpUser stay a drop-in helper for every test.
let bootstrapAdminCookie: string | null = null;

/** Cleared by the test setup's beforeEach (storage resets between tests). */
export function resetTestState(): void {
	bootstrapAdminCookie = null;
}

/** Signs up (or, post-bootstrap, admin-creates) a user and returns their cookie. */
export async function signUpUser(name: string, email: string): Promise<string> {
	const res = await appFetch("/api/auth/sign-up/email", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ name, email, password: "password1234" }),
	});
	if (res.status === 200) {
		const cookie = cookieFromResponse(res);
		bootstrapAdminCookie ??= cookie;
		return cookie;
	}
	if (res.status !== 403) {
		throw new Error(`sign-up failed with ${res.status}: ${await res.text()}`);
	}

	// Public sign-up is closed after the first user: create via the instance
	// admin and sign in with the generated password to obtain a session.
	if (!bootstrapAdminCookie) {
		throw new Error("public sign-up is closed but no bootstrap admin exists");
	}
	const created = await apiJson(
		"POST",
		"/api/v2/users",
		{ email, name },
		bootstrapAdminCookie,
	);
	if (created.status !== 201) {
		throw new Error(
			`admin user create failed with ${created.status}: ${await created.text()}`,
		);
	}
	const { generatedPassword } = (await created.json()) as {
		generatedPassword?: string;
	};
	if (!generatedPassword) throw new Error("create did not return a password");

	const signIn = await appFetch("/api/auth/sign-in/email", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ email, password: generatedPassword }),
	});
	if (signIn.status !== 200) {
		throw new Error(
			`sign-in failed with ${signIn.status}: ${await signIn.text()}`,
		);
	}
	return cookieFromResponse(signIn);
}

/**
 * Creates a *second* instance admin through the bootstrap admin and returns
 * their session cookie. Requires a prior signUpUser to have established the
 * bootstrap admin. Useful for testing the instance-admin workspace bypass,
 * which needs an admin who is not a member of a workspace another admin owns.
 */
export async function signUpAdmin(
	name: string,
	email: string,
): Promise<string> {
	if (!bootstrapAdminCookie) {
		throw new Error("signUpAdmin requires an existing bootstrap admin");
	}
	const created = await apiJson(
		"POST",
		"/api/v2/users",
		{ email, name, grantAdmin: true },
		bootstrapAdminCookie,
	);
	if (created.status !== 201) {
		throw new Error(
			`admin create failed with ${created.status}: ${await created.text()}`,
		);
	}
	const { generatedPassword } = (await created.json()) as {
		generatedPassword?: string;
	};
	if (!generatedPassword) throw new Error("create did not return a password");

	const signIn = await appFetch("/api/auth/sign-in/email", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ email, password: generatedPassword }),
	});
	if (signIn.status !== 200) {
		throw new Error(
			`sign-in failed with ${signIn.status}: ${await signIn.text()}`,
		);
	}
	return cookieFromResponse(signIn);
}

export async function apiGet(path: string, cookie?: string): Promise<Response> {
	return appFetch(path, { headers: cookie ? { cookie } : {} });
}

/**
 * The id of the instance default report template, seeded at bootstrap signup.
 * Reports need a real template id now that builtins are gone. Selects the row
 * flagged isDefault (Daily) — the one-default unique index guarantees it is
 * unique — so a pre-existing custom template can't shadow it.
 */
export async function defaultTemplateId(cookie: string): Promise<string> {
	const res = await apiGet("/api/v2/report-templates", cookie);
	if (!res.ok) {
		throw new Error(
			`report-templates list failed: ${res.status} ${await res.text()}`,
		);
	}
	const list = (await res.json()) as Array<{ id: string; isDefault: boolean }>;
	const found = list.find((t) => t.isDefault);
	if (!found) throw new Error("no default report template was seeded");
	return found.id;
}

export async function apiJson(
	method: "POST" | "PUT" | "PATCH" | "DELETE",
	path: string,
	body: unknown,
	cookie?: string,
): Promise<Response> {
	return appFetch(path, {
		method,
		headers: {
			"content-type": "application/json",
			...(cookie ? { cookie } : {}),
		},
		body: body === undefined ? undefined : JSON.stringify(body),
	});
}

/**
 * Issues a user ingest token for the cookie's user, as signing in on a device
 * does, and returns the plaintext with the row id and the user.
 */
export async function issueIngestToken(cookie: string, machineName = "laptop") {
	const me = (await (await apiGet("/api/v2/me", cookie)).json()) as {
		user: { id: string; name: string };
	};
	const token = generateUserIngestToken();
	const row = await createUserIngestToken(createDb(env.DB), {
		userId: me.user.id,
		machineName,
		tokenHash: await hashToken(token),
	});
	return { token, tokenId: row.id, user: me.user };
}

/**
 * Issues an OAuth access token for the cookie's user, as allowing a client on
 * the consent screen does: a client, the user's grant of `scopes`, and a token
 * bound to `resource` (`/api/v2` by default, or `/mcp`), reaching `access`
 * (everything by default). Returns the bearer
 * value. The flow itself is covered by oauth.test.ts and oauth-apps.test.ts.
 */
export async function issueAccessToken(
	cookie: string,
	scopes: TokenScope[],
	resource: "api" | "mcp" = "api",
	access: CredentialAccessInput = { mode: "all" },
): Promise<string> {
	const me = (await (await apiGet("/api/v2/me", cookie)).json()) as {
		user: { id: string };
	};
	const db = createDb(env.DB);
	const clientId = `test-client-${crypto.randomUUID()}`;
	const scopeJson = JSON.stringify(scopes);
	await db.insert(schema.oauthClient).values({
		id: crypto.randomUUID(),
		clientId,
		name: "Test client",
		redirectUris: "[]",
		scopes: scopeJson,
	});
	const consentId = crypto.randomUUID();
	await db.insert(schema.oauthConsent).values({
		id: consentId,
		clientId,
		userId: me.user.id,
		scopes: scopeJson,
	});
	const [first, ...rest] = consentAccessWrites(db, consentId, access);
	await db.batch([first, ...rest]);
	const secret = generateUserIngestToken().slice("spantail_uit_".length);
	await db.insert(schema.oauthAccessToken).values({
		id: crypto.randomUUID(),
		token: await hashToken(secret),
		clientId,
		userId: me.user.id,
		resources: JSON.stringify([
			resource === "api" ? `${BASE}/api/v2` : `${BASE}/mcp`,
		]),
		scopes: scopeJson,
		expiresAt: new Date(Date.now() + 60 * 60 * 1000),
	});
	return `${OAT_PREFIX}${secret}`;
}

/**
 * Writes one agent session of `cookie`'s user directly, the way ingest stores
 * it, so work-entry links (which reference agent_sessions) can name it. The
 * title is `description`, so readers that show titles have one to show.
 */
export async function insertAgentSession(
	cookie: string,
	input: {
		workspaceId: string;
		sessionId: string;
		projectId?: string;
		description?: string;
		context?: { repositories?: string[]; branches?: string[]; refs?: string[] };
		startedAt?: string;
		endedAt?: string;
	},
): Promise<string> {
	const me = (await (await apiGet("/api/v2/me", cookie)).json()) as {
		user: { id: string };
	};
	const id = crypto.randomUUID();
	await createDb(env.DB)
		.insert(schema.agentSessions)
		.values({
			id,
			userId: me.user.id,
			product: "claude_code",
			productSessionId: input.sessionId,
			workspaceId: input.workspaceId,
			projectId: input.projectId ?? null,
			destinationSource: "explicit",
			repositoryUrl: input.context?.repositories?.[0] ?? null,
			title: input.description ?? null,
			branches: input.context?.branches ?? null,
			refs: input.context?.refs ?? null,
			startedAt: new Date(input.startedAt ?? input.endedAt ?? Date.now()),
			endedAt: input.endedAt ? new Date(input.endedAt) : null,
		});
	return id;
}

/**
 * Signs a device in for the cookie's user, as `spantail signin` and the
 * consent page do, allowing what `approval` says (read + write and access to
 * everything by default). Returns the device's API token and its id.
 */
export async function signInDevice(
	cookie: string,
	approval: ApproveCredentialInput = {
		scopes: ["read", "write"],
		access: { mode: "all" },
	},
): Promise<{ apiToken: string; ingestToken: string; deviceId: string }> {
	const start = (await (
		await apiJson("POST", "/api/v2/connect", { machineName: "laptop" })
	).json()) as { deviceCode: string; userCode: string };
	const approve = await apiJson(
		"POST",
		`/api/v2/connect/requests/${start.userCode}/approve`,
		approval,
		cookie,
	);
	if (approve.status !== 204) {
		throw new Error(
			`approve failed: ${approve.status} ${await approve.text()}`,
		);
	}
	const connected = (await (
		await apiJson("POST", "/api/v2/connect/token", {
			deviceCode: start.deviceCode,
		})
	).json()) as { apiToken: string; ingestToken: string };
	const row = await findUserIngestTokenByHash(
		createDb(env.DB),
		await hashToken(connected.ingestToken),
	);
	if (!row) throw new Error("device not found");
	return { ...connected, deviceId: row.id };
}
