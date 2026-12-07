import { env, exports } from "cloudflare:workers";
import { generateUserIngestToken, hashToken } from "@spantail/core";
import {
	createDb,
	createUserIngestToken,
	getAgentById,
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
		"/api/v1/users",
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
		"/api/v1/users",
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
	const res = await apiGet("/api/v1/report-templates", cookie);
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
 * Issues a user ingest token for the cookie's user, as connecting a machine
 * does, and returns the plaintext with the row id and the user.
 */
export async function issueIngestToken(cookie: string, machineName = "laptop") {
	const me = (await (await apiGet("/api/v1/me", cookie)).json()) as {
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
 * Registers a V1 agent for the cookie's user. V1 registration and ingest are
 * retired, so V1 agent activity — still read until its readers move to V2 —
 * is written directly, as an upgraded instance holds it.
 */
export async function insertV1Agent(cookie: string, name = "CC") {
	const me = (await (await apiGet("/api/v1/me", cookie)).json()) as {
		user: { id: string };
	};
	const id = crypto.randomUUID();
	await createDb(env.DB)
		.insert(schema.agents)
		.values({ id, userId: me.user.id, type: "claude_code", name });
	return id;
}

/**
 * Writes one V1 agent session of a V1 agent (see insertV1Agent), with the V2
 * agent session migration 0020 carries it over as: the same id, so work-entry
 * links (which reference agent_sessions) can name it. The title is the V1
 * description here, so readers that show titles have one to show.
 */
export async function insertV1AgentEntry(
	agentId: string,
	input: {
		workspaceId: string;
		sessionId: string;
		projectId?: string;
		durationMinutes: number;
		usage?: typeof schema.agentEntries.$inferInsert.usage;
		context?: typeof schema.agentEntries.$inferInsert.context;
		description?: string;
		startedAt?: string;
		endedAt?: string;
	},
) {
	const db = createDb(env.DB);
	const agent = await getAgentById(db, agentId);
	if (!agent) throw new Error(`no agent ${agentId}`);
	const id = crypto.randomUUID();
	const startedAt = new Date(input.startedAt ?? input.endedAt ?? Date.now());
	await db.insert(schema.agentEntries).values({
		id,
		workspaceId: input.workspaceId,
		ownerUserId: agent.userId,
		projectId: input.projectId ?? null,
		agentId,
		sessionId: input.sessionId,
		durationMinutes: input.durationMinutes,
		usage: input.usage ?? null,
		context: input.context ?? null,
		description: input.description ?? null,
		startedAt,
		endedAt: input.endedAt ? new Date(input.endedAt) : null,
	});
	// One user's V1 session id under two agents keeps its id on the first; the
	// others are told apart by their V1 id, as in migration 0020.
	const taken = await env.DB.prepare(
		"SELECT id FROM agent_sessions WHERE user_id = ? AND external_session_id = ? LIMIT 1",
	)
		.bind(agent.userId, input.sessionId)
		.first();
	await db.insert(schema.agentSessions).values({
		id,
		userId: agent.userId,
		product: "claude_code",
		externalSessionId: taken ? `${input.sessionId}~v1:${id}` : input.sessionId,
		workspaceId: input.workspaceId,
		projectId: input.projectId ?? null,
		destinationSource: "explicit",
		repositoryUrl: input.context?.repositories?.[0] ?? null,
		title: input.description ?? null,
		branches: input.context?.branches ?? null,
		refs: input.context?.refs ?? null,
		startedAt,
		endedAt: input.endedAt ? new Date(input.endedAt) : null,
	});
	return id;
}
