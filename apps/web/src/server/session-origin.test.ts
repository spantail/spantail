import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

import worker from "./index";
import { getOutbox } from "./lib/mail/mailer";

afterEach(() => {
	vi.unstubAllEnvs();
});

// The session cookie's name depends on the origin (`__Secure-` on https), so
// the handler that sets it and the middleware that reads it must resolve the
// same origin, whether or not BETTER_AUTH_URL names it.
describe.each([
	{ name: "https, no BETTER_AUTH_URL", origin: "https://app.workers.dev" },
	{ name: "http localhost, no BETTER_AUTH_URL", origin: "http://localhost" },
	{
		name: "https, BETTER_AUTH_URL set",
		origin: "https://app.example.com",
		configured: "https://app.example.com",
	},
])("$name", ({ origin, configured }) => {
	// Better Auth also reads BETTER_AUTH_URL from process.env, which the test
	// pool fills from the bindings, so it is replaced in both places.
	function client() {
		vi.stubEnv("BETTER_AUTH_URL", configured);
		const instanceEnv = {
			...env,
			BETTER_AUTH_URL: configured,
		} as unknown as Env;
		let cookie = "";
		return async (
			method: string,
			path: string,
			body?: unknown,
			headers?: Record<string, string>,
		) => {
			const res = await worker.fetch(
				new Request(`${origin}${path}`, {
					method,
					headers: {
						origin,
						...(cookie ? { cookie } : {}),
						...(body ? { "content-type": "application/json" } : {}),
						...headers,
					},
					body: body ? JSON.stringify(body) : undefined,
				}) as Parameters<typeof worker.fetch>[0],
				instanceEnv,
				createExecutionContext(),
			);
			const set = res.headers.getSetCookie()[0]?.split(";")[0];
			if (set) cookie = set.endsWith("=") ? "" : set;
			return res;
		};
	}

	const email = "admin@example.com";
	const password = "password1234";

	it("keeps a person signed in on the API from sign-up to sign-in", async () => {
		const call = client();
		const signUp = await call("POST", "/api/auth/sign-up/email", {
			name: "Admin",
			email,
			password,
		});
		expect(signUp.status).toBe(200);
		const secure = origin.startsWith("https://");
		expect(signUp.headers.get("set-cookie")?.startsWith("__Secure-")).toBe(
			secure,
		);
		expect((await call("GET", "/api/v2/me")).status).toBe(200);
		expect((await call("GET", "/api/v2/workspaces")).status).toBe(200);

		expect((await call("POST", "/api/auth/sign-out", {})).status).toBe(200);
		expect((await call("GET", "/api/v2/me")).status).toBe(401);

		const signIn = await call("POST", "/api/auth/sign-in/email", {
			email,
			password,
		});
		expect(signIn.status).toBe(200);
		expect((await call("GET", "/api/v2/me")).status).toBe(200);

		const change = await call("POST", "/api/auth/change-password", {
			currentPassword: password,
			newPassword: "new-password1234",
			revokeOtherSessions: true,
		});
		expect(change.status).toBe(200);
		expect((await call("GET", "/api/v2/me")).status).toBe(200);
	});

	it("lets an invited member join and sign in", async () => {
		const admin = client();
		await admin("POST", "/api/auth/sign-up/email", {
			name: "Admin",
			email,
			password,
		});
		await admin("PATCH", "/api/v2/instance/settings/email", {
			emailEnabled: true,
			emailFromAddress: "noreply@example.com",
		});
		const invite = await admin("POST", "/api/v2/invitations", {
			email: "member@example.com",
		});
		expect(invite.status).toBe(201);
		const link = getOutbox()[0]?.html.match(/"(http[^"]*)\/invite\/([\w-]+)"/);
		expect(link?.[1]).toBe(origin);

		const member = client();
		const accept = await member(
			"POST",
			`/api/v2/invitations/accept/${link?.[2]}`,
			{ name: "Member", password },
		);
		expect(accept.ok).toBe(true);
		const signIn = await member("POST", "/api/auth/sign-in/email", {
			email: "member@example.com",
			password,
		});
		expect(signIn.status).toBe(200);
		expect((await member("GET", "/api/v2/me")).status).toBe(200);
	});

	it("opens the realtime WebSocket with the session cookie", async () => {
		const call = client();
		await call("POST", "/api/auth/sign-up/email", {
			name: "Admin",
			email,
			password,
		});
		const res = await call("GET", "/api/v2/realtime", undefined, {
			upgrade: "websocket",
		});
		expect(res.status).toBe(101);
		res.webSocket?.accept();
		res.webSocket?.close();
	});
});
