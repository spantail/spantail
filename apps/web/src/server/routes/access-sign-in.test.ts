import { env } from "cloudflare:workers";
import {
	createDb,
	createInvitation,
	findUserByEmail,
	updateUser,
	upsertInstanceOauthSettings,
} from "@spantail/db";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
	accessClaims,
	createAccessTeam,
	type TestAccessTeam,
} from "../../../test/access-token";
import { apiGet, appFetch, signUpUser } from "../../../test/helpers";

const settings = env as Env & {
	CF_ACCESS_TEAM_DOMAIN?: string;
	CF_ACCESS_AUD?: string;
};
let team: TestAccessTeam;

beforeEach(async () => {
	team = await createAccessTeam();
	settings.CF_ACCESS_TEAM_DOMAIN = new URL(team.issuer).host;
	settings.CF_ACCESS_AUD = team.aud;
	// The team's signing keys, as Access serves them.
	const realFetch = globalThis.fetch;
	vi.spyOn(globalThis, "fetch").mockImplementation((input, init) =>
		String(input) === `${team.issuer}/cdn-cgi/access/certs`
			? Promise.resolve(Response.json({ keys: [team.publicJwk] }))
			: realFetch(input, init),
	);
});

afterEach(() => {
	delete settings.CF_ACCESS_TEAM_DOMAIN;
	delete settings.CF_ACCESS_AUD;
	vi.restoreAllMocks();
});

async function signInThroughAccess(email: string, redirect = "/projects") {
	const token = await team.sign(accessClaims(team, email));
	return appFetch(`/auth/access?redirect=${encodeURIComponent(redirect)}`, {
		headers: { "cf-access-jwt-assertion": token },
		redirect: "manual",
	});
}

const sessionCookie = (res: Response) =>
	res.headers
		.getSetCookie()
		.map((c) => c.split(";")[0])
		.find((c) => c?.includes("session_token"));

it("signs an existing user in by email and comes back", async () => {
	await signUpUser("Admin", "admin@example.com");
	const res = await signInThroughAccess("Admin@Example.com");
	expect(res.status).toBe(302);
	expect(res.headers.get("location")).toBe("/projects");
	const cookie = sessionCookie(res);
	expect(cookie).toBeDefined();
	const me = (await (await apiGet("/api/v2/me", cookie)).json()) as {
		user: { email: string };
	};
	expect(me.user.email).toBe("admin@example.com");
});

it("ends the session with the Access token", async () => {
	await signUpUser("Admin", "admin@example.com");
	const claims = accessClaims(team, "admin@example.com");
	const res = await appFetch("/auth/access", {
		headers: { "cf-access-jwt-assertion": await team.sign(claims) },
		redirect: "manual",
	});
	expect(res.status).toBe(302);
	const latest = await env.DB.prepare(
		"SELECT expires_at FROM session ORDER BY created_at DESC LIMIT 1",
	).first<{ expires_at: number }>();
	expect(latest?.expires_at).toBe((claims.exp as number) * 1000);
});

it("never redirects to another site", async () => {
	await signUpUser("Admin", "admin@example.com");
	for (const redirect of [
		"//evil.example",
		"/\\evil.example",
		"/\t/evil.example",
		"/a/..//evil.example",
	]) {
		const res = await signInThroughAccess("admin@example.com", redirect);
		expect(res.headers.get("location")).toBe("/");
	}
});

it("sends an unverified token to the login screen", async () => {
	await signUpUser("Admin", "admin@example.com");
	const other = await createAccessTeam();
	const res = await appFetch("/auth/access", {
		headers: {
			"cf-access-jwt-assertion": await other.sign(
				accessClaims(team, "admin@example.com"),
			),
		},
		redirect: "manual",
	});
	expect(res.headers.get("location")).toBe("/login?accessError=invalid");
	expect(sessionCookie(res)).toBeUndefined();
	const missing = await appFetch("/auth/access", { redirect: "manual" });
	expect(missing.headers.get("location")).toBe("/login?accessError=invalid");
});

it("admits a new email only by invitation, applying its grants", async () => {
	await signUpUser("Admin", "admin@example.com");
	const refused = await signInThroughAccess("new@example.com");
	// Keeps the destination for the sign-in method the user falls back to.
	expect(refused.headers.get("location")).toBe(
		"/login?accessError=not_allowed&redirect=%2Fprojects",
	);

	const db = createDb(env.DB);
	const admin = await findUserByEmail(db, "admin@example.com");
	await createInvitation(db, {
		email: "new@example.com",
		tokenHash: crypto.randomUUID(),
		invitedByUserId: admin?.id as string,
		grantAdmin: false,
		grantCanManageTemplates: true,
		expiresAt: new Date(Date.now() + 86_400_000),
	});
	const res = await signInThroughAccess("new@example.com");
	expect(res.headers.get("location")).toBe("/projects");
	const created = await findUserByEmail(db, "new@example.com");
	expect(created?.canManageTemplates).toBe(true);
	expect(created?.emailVerified).toBe(true);
});

it("admits a new email in a self-join domain", async () => {
	await signUpUser("Admin", "admin@example.com");
	const db = createDb(env.DB);
	await upsertInstanceOauthSettings(db, {
		googleOAuthEnabled: false,
		githubOAuthEnabled: false,
		googleAllowedDomains: ["example.org"],
	});
	const res = await signInThroughAccess("joiner@example.org");
	expect(res.headers.get("location")).toBe("/projects");
});

it("refuses a disabled user and an instance not set up yet", async () => {
	expect(
		(await signInThroughAccess("first@example.com", "/")).headers.get(
			"location",
		),
	).toBe("/login?accessError=not_set_up");

	await signUpUser("Admin", "admin@example.com");
	await signUpUser("Member", "member@example.com");
	const db = createDb(env.DB);
	const member = await findUserByEmail(db, "member@example.com");
	await updateUser(db, member?.id as string, { disabled: true });
	expect(
		(await signInThroughAccess("member@example.com", "/")).headers.get(
			"location",
		),
	).toBe("/login?accessError=disabled");
});

it("tells the SPA where to sign in again, and is off when not configured", async () => {
	const signedOut = await apiGet("/api/v2/me");
	expect(signedOut.status).toBe(401);
	expect(signedOut.headers.get("x-spantail-sign-in")).toBe("/auth/access");
	const instance = (await (await apiGet("/api/v2/instance")).json()) as {
		authProviders: { cloudflareAccess: boolean };
	};
	expect(instance.authProviders.cloudflareAccess).toBe(true);

	delete settings.CF_ACCESS_TEAM_DOMAIN;
	expect(
		(await apiGet("/api/v2/me")).headers.get("x-spantail-sign-in"),
	).toBeNull();
	expect((await appFetch("/auth/access")).status).toBe(404);
});
