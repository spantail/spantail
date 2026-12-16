import {
	createExecutionContext,
	waitOnExecutionContext,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import type { CreatedUser, Instance, OauthSettings } from "@spantail/core";
import { createDb, findUserByEmail, updateUser } from "@spantail/db";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { BASE, signUpUser } from "../../test/helpers";
import worker from "./index";
import { getOutbox } from "./lib/mail/mailer";

type Provider = "google" | "github";
interface Profile {
	email: string;
	name?: string;
	verified?: boolean;
}

const ADMIN = { email: "admin@example.com", password: "password1234" };
const SETTINGS = "/api/v2/instance/settings/oauth";

// Both providers have credentials here; a test removes them to stand for an
// instance whose OAuth credentials are gone from the server's environment.
let credentials: Record<Provider, boolean>;
// The account the person picks at the provider in the mocked OAuth flow.
let profile: Profile;

beforeEach(() => {
	credentials = { google: true, github: true };
	vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
		const url = input instanceof Request ? input.url : String(input);
		const verified = profile.verified ?? true;
		const id = `id-${profile.email}`;
		switch (url) {
			case "https://oauth2.googleapis.com/token": {
				const part = (value: unknown) =>
					btoa(JSON.stringify(value)).replace(/=+$/, "");
				const claims = {
					sub: id,
					email: profile.email,
					email_verified: verified,
					name: profile.name ?? "From Google",
				};
				return Response.json({
					access_token: "at",
					token_type: "Bearer",
					expires_in: 3600,
					id_token: `${part({ alg: "RS256" })}.${part(claims)}.sig`,
				});
			}
			case "https://github.com/login/oauth/access_token":
				return Response.json({ access_token: "at", token_type: "bearer" });
			case "https://api.github.com/user":
				return Response.json({
					id,
					login: "octocat",
					name: profile.name ?? "From GitHub",
					email: profile.email,
				});
			case "https://api.github.com/user/emails":
				return Response.json([
					{ email: profile.email, primary: true, verified },
				]);
			default:
				throw new Error(`unexpected fetch: ${url}`);
		}
	});
});

afterEach(() => {
	vi.restoreAllMocks();
});

async function call(
	method: string,
	path: string,
	options: { cookie?: string; body?: unknown } = {},
): Promise<Response> {
	const ctx = createExecutionContext();
	const credential = (on: boolean) => (on ? "test-credential" : "");
	const res = await worker.fetch(
		new Request(`${BASE}${path}`, {
			method,
			redirect: "manual",
			headers: {
				origin: BASE,
				...(options.body === undefined
					? {}
					: { "content-type": "application/json" }),
				...(options.cookie ? { cookie: options.cookie } : {}),
			},
			body:
				options.body === undefined ? undefined : JSON.stringify(options.body),
		}) as Parameters<typeof worker.fetch>[0],
		{
			...env,
			GOOGLE_OAUTH_CLIENT_ID: credential(credentials.google),
			GOOGLE_OAUTH_CLIENT_SECRET: credential(credentials.google),
			GITHUB_OAUTH_CLIENT_ID: credential(credentials.github),
			GITHUB_OAUTH_CLIENT_SECRET: credential(credentials.github),
		} as Env,
		ctx,
	);
	await waitOnExecutionContext(ctx);
	return res;
}

function cookies(res: Response): string {
	return res.headers
		.getSetCookie()
		.map((cookie) => cookie.split(";")[0])
		.join("; ");
}

/** Returns from the provider; the response is the redirect back to the app. */
async function finishOauth(start: Response, provider: Provider, cookie = "") {
	expect(start.status).toBe(200);
	const { url } = (await start.json()) as { url: string };
	const state = new URL(url).searchParams.get("state");
	return call("GET", `/api/auth/callback/${provider}?code=c&state=${state}`, {
		cookie: [cookie, cookies(start)].filter(Boolean).join("; "),
	});
}

async function signInWith(provider: Provider, as: Profile) {
	profile = as;
	const start = await call("POST", "/api/auth/sign-in/social", {
		body: { provider, callbackURL: "/", errorCallbackURL: "/login" },
	});
	return finishOauth(start, provider);
}

/** Adds a provider to the signed-in user's own account. */
async function link(cookie: string, provider: Provider, email: string) {
	profile = { email };
	const start = await call("POST", "/api/auth/link-social", {
		cookie,
		body: { provider, callbackURL: "/settings/sign-in" },
	});
	const res = await finishOauth(start, provider, cookie);
	expect(res.headers.get("location")).toBe("/settings/sign-in");
}

function patch(cookie: string, body: unknown) {
	return call("PATCH", SETTINGS, { cookie, body });
}

const signInWithPassword = (body = ADMIN) =>
	call("POST", "/api/auth/sign-in/email", { body });

async function instance() {
	return (await (await call("GET", "/api/v2/instance")).json()) as Instance;
}

/** An admin signed in with a password, with `on` turned on and `linked` added. */
async function setUp(on: Provider[], linked: Provider[]) {
	const admin = await signUpUser("Admin", ADMIN.email);
	const res = await patch(admin, {
		googleOAuthEnabled: on.includes("google"),
		githubOAuthEnabled: on.includes("github"),
	});
	expect(res.status).toBe(200);
	for (const provider of linked) await link(admin, provider, ADMIN.email);
	return admin;
}

/** An instance with password sign-in off. */
async function passwordOff(on: Provider[] = ["google"], linked = on) {
	const admin = await setUp(on, linked);
	expect((await patch(admin, { passwordEnabled: false })).status).toBe(200);
	return admin;
}

async function accountId(cookie: string, providerId: string) {
	const rows = (await (
		await call("GET", "/api/auth/list-accounts", { cookie })
	).json()) as Array<{ id: string; providerId: string }>;
	return rows.find((row) => row.providerId === providerId)?.id;
}

async function unlink(cookie: string, providerId: string) {
	return call("POST", "/api/auth/unlink-account", {
		cookie,
		body: { accountId: await accountId(cookie, providerId) },
	});
}

it("is on by default and reported to admins and signed-out pages", async () => {
	const admin = await setUp([], []);
	expect((await instance()).passwordEnabled).toBe(true);
	const settings = await call("GET", SETTINGS, { cookie: admin });
	expect(((await settings.json()) as OauthSettings).passwordEnabled).toBe(true);

	await patch(admin, { googleOAuthEnabled: true });
	await link(admin, "google", ADMIN.email);
	const off = await patch(admin, { passwordEnabled: false });
	expect(((await off.json()) as OauthSettings).passwordEnabled).toBe(false);
	expect(await instance()).toMatchObject({
		passwordEnabled: false,
		authProviders: { google: true, github: false },
	});
});

it("refuses to turn password off while no provider is usable", async () => {
	const admin = await setUp(["google"], ["google"]);
	await patch(admin, { googleOAuthEnabled: false });
	expect((await patch(admin, { passwordEnabled: false })).status).toBe(409);

	// On, but without its credentials, is not usable either.
	await patch(admin, { googleOAuthEnabled: true });
	credentials.google = false;
	expect((await patch(admin, { passwordEnabled: false })).status).toBe(409);
	expect((await instance()).passwordEnabled).toBe(true);
});

it("refuses to turn password off until the admin has a usable provider added", async () => {
	const admin = await setUp(["google", "github"], []);
	expect((await patch(admin, { passwordEnabled: false })).status).toBe(409);

	// An added account whose provider is off doesn't count.
	await link(admin, "github", ADMIN.email);
	expect(
		(
			await patch(admin, {
				passwordEnabled: false,
				githubOAuthEnabled: false,
			})
		).status,
	).toBe(409);
	expect((await patch(admin, { passwordEnabled: false })).status).toBe(200);
});

it("keeps the last usable provider on while password is off", async () => {
	const admin = await passwordOff(["google"]);
	expect((await patch(admin, { googleOAuthEnabled: false })).status).toBe(409);
	// Turning password back on at the same time is fine.
	expect(
		(await patch(admin, { googleOAuthEnabled: false, passwordEnabled: true }))
			.status,
	).toBe(200);
});

it("keeps the provider the admin signs in with on while password is off", async () => {
	const admin = await passwordOff(["google", "github"], ["google"]);
	expect((await patch(admin, { googleOAuthEnabled: false })).status).toBe(409);
	expect((await patch(admin, { githubOAuthEnabled: false })).status).toBe(200);
});

it("refuses every password endpoint while off and keeps passwords and sessions", async () => {
	const admin = await setUp(["google"], ["google"]);
	await call("PATCH", "/api/v2/instance/settings/email", {
		cookie: admin,
		body: { emailEnabled: true, emailFromAddress: "noreply@example.com" },
	});
	// A reset link sent before the switch must not work after it.
	const reset = { email: ADMIN.email };
	await call("POST", "/api/auth/request-password-reset", { body: reset });
	const token = getOutbox()[0]?.html.match(/\/reset-password\/([\w-]+)/)?.[1];
	expect(token).toBeTruthy();
	await patch(admin, { passwordEnabled: false });

	const refused = [
		await signInWithPassword(),
		await call("POST", "/api/auth/request-password-reset", { body: reset }),
		await call("GET", `/api/auth/reset-password/${token}?callbackURL=/`),
		await call("POST", "/api/auth/reset-password", {
			body: { token, newPassword: "changed-password" },
		}),
		await call("POST", "/api/auth/change-password", {
			cookie: admin,
			body: {
				currentPassword: ADMIN.password,
				newPassword: "changed-password",
			},
		}),
	];
	for (const res of refused) {
		expect(res.status, res.url).toBe(403);
		expect(await res.json()).toMatchObject({ code: "PASSWORD_SIGN_IN_OFF" });
	}
	expect(getOutbox()).toHaveLength(1);

	// The session from before stays, and the same password works again later.
	expect((await call("GET", "/api/v2/me", { cookie: admin })).status).toBe(200);
	expect((await patch(admin, { passwordEnabled: true })).status).toBe(200);
	expect((await signInWithPassword()).status).toBe(200);
});

it("treats password sign-in as on while no provider is usable", async () => {
	const admin = await passwordOff(["google"]);
	expect((await signInWithPassword()).status).toBe(403);

	credentials.google = false;
	expect(await instance()).toMatchObject({
		passwordEnabled: true,
		authProviders: { google: false, github: false },
	});
	expect((await signInWithPassword()).status).toBe(200);
	// Other settings can still be saved, and don't change the choice.
	expect((await patch(admin, { googleAllowedDomains: [] })).status).toBe(200);

	// With the credentials back, the admin's choice applies again.
	credentials.google = true;
	expect((await signInWithPassword()).status).toBe(403);
});

it("doesn't turn password off when a recovering admin turns a provider on", async () => {
	const admin = await passwordOff(["google"]);
	credentials.google = false;
	// GitHub isn't added to the admin's account: going without passwords now
	// would lock them out.
	expect((await patch(admin, { githubOAuthEnabled: true })).status).toBe(200);
	expect((await instance()).passwordEnabled).toBe(true);
	expect((await signInWithPassword()).status).toBe(200);
});

it("judges removing an account by the methods usable now", async () => {
	const admin = await setUp(["google", "github"], ["google", "github"]);
	await patch(admin, { passwordEnabled: false });

	// Two usable ways in: one can go, then the last can't. The stored password
	// isn't a way in while password sign-in is off.
	expect((await unlink(admin, "github")).status).toBe(200);
	expect((await unlink(admin, "google")).status).toBe(400);

	// An account whose provider is off can go, whatever else there is.
	await link(admin, "github", ADMIN.email);
	await patch(admin, { githubOAuthEnabled: false });
	expect((await unlink(admin, "github")).status).toBe(200);

	// With password on again, Google isn't the only way in.
	await patch(admin, { passwordEnabled: true });
	expect((await unlink(admin, "google")).status).toBe(200);
});

it("lets someone remove their only account once its provider is off", async () => {
	const admin = await passwordOff(["google", "github"]);
	await call("POST", "/api/v2/users", {
		cookie: admin,
		body: { email: "ken@example.com", name: "Ken" },
	});
	const ken = cookies(await signInWith("github", { email: "ken@example.com" }));
	expect((await unlink(ken, "github")).status).toBe(400);
	await patch(admin, { githubOAuthEnabled: false });
	expect((await unlink(ken, "github")).status).toBe(200);
});

it.each(["google", "github"] as const)(
	"adds a user without a password, who signs in with %s",
	async (provider) => {
		const admin = await passwordOff(["google", "github"]);
		const res = await call("POST", "/api/v2/users", {
			cookie: admin,
			body: { email: "Ken@Example.com", name: "Ken", grantAdmin: true },
		});
		expect(res.status).toBe(201);
		const created = (await res.json()) as CreatedUser;
		expect(created).toMatchObject({
			email: "ken@example.com",
			hasPassword: false,
			providers: [],
			isAdmin: true,
		});
		expect(created.generatedPassword).toBeUndefined();

		// Someone else's unverified claim to that address gets nowhere.
		const unverified = await signInWith(provider, {
			email: "ken@example.com",
			verified: false,
		});
		expect(unverified.headers.get("location")).toBe(
			"/login?error=account_not_linked",
		);

		const signedIn = await signInWith(provider, { email: "ken@example.com" });
		expect(signedIn.headers.get("location")).toBe("/");
		const me = await call("GET", "/api/v2/me", { cookie: cookies(signedIn) });
		expect(await me.json()).toMatchObject({
			user: { id: created.id, name: "Ken" },
		});
	},
);

it("still generates a password for an added user while password is on", async () => {
	const admin = await setUp(["google"], ["google"]);
	const res = await call("POST", "/api/v2/users", {
		cookie: admin,
		body: { email: "ken@example.com", name: "Ken" },
	});
	const created = (await res.json()) as CreatedUser;
	expect(created.hasPassword).toBe(true);
	expect(
		(
			await signInWithPassword({
				email: "ken@example.com",
				password: created.generatedPassword ?? "",
			})
		).status,
	).toBe(200);
});

it("accepts an invitation only through a matching verified provider email while off", async () => {
	const admin = await passwordOff(["google", "github"]);
	await call("PATCH", "/api/v2/instance/settings/email", {
		cookie: admin,
		body: { emailEnabled: true, emailFromAddress: "noreply@example.com" },
	});
	await call("POST", "/api/v2/invitations", {
		cookie: admin,
		body: { email: "kimura@example.com" },
	});
	const token = getOutbox()[0]?.html.match(/\/invite\/([\w-]+)/)?.[1];
	const accept = `/api/v2/invitations/accept/${token}`;

	const withPassword = await call("POST", accept, {
		body: { name: "Kimura", password: "password1234" },
	});
	expect(withPassword.status).toBe(403);

	for (const other of [
		{ email: "someone@example.com" },
		{ email: "kimura@example.com", verified: false },
	]) {
		const refused = await signInWith("github", other);
		expect(
			new URL(refused.headers.get("location") ?? "", BASE).searchParams.get(
				"error",
			),
		).toBe("SIGN_IN_NOT_ALLOWED");
	}
	expect((await call("GET", accept)).status).toBe(200);

	const joined = await signInWith("github", {
		email: "kimura@example.com",
		name: "Kimura Ken",
	});
	expect(joined.headers.get("location")).toBe("/");
	expect((await call("GET", accept)).status).toBe(404);
	const row = await findUserByEmail(createDb(env.DB), "kimura@example.com");
	expect(row?.name).toBe("Kimura Ken");
});

it("sends a disabled user back to the sign-in page with the reason", async () => {
	const admin = await passwordOff(["google"]);
	const created = (await (
		await call("POST", "/api/v2/users", {
			cookie: admin,
			body: { email: "ken@example.com", name: "Ken" },
		})
	).json()) as CreatedUser;
	await updateUser(createDb(env.DB), created.id, { disabled: true });
	const res = await signInWith("google", { email: "ken@example.com" });
	expect(res.headers.get("location")).toContain(
		"/login?error=ACCOUNT_DISABLED",
	);
});
