import { expect, it } from "vitest";

import {
	apiGet,
	apiJson,
	appFetch,
	BASE,
	signUpUser,
} from "../../../test/helpers";

const upgrade = (cookie: string) => ({
	cookie,
	upgrade: "websocket",
	origin: BASE,
});

it("opens the stream with no instance setting to turn on", async () => {
	const admin = await signUpUser("Admin", "admin@example.com");

	const res = await appFetch("/api/v1/realtime", {
		headers: upgrade(admin),
	});
	expect(res.status).toBe(101);
	res.webSocket?.accept();
	res.webSocket?.close();
});

it("keeps the deprecated reader reporting realtime as on", async () => {
	const admin = await signUpUser("Admin", "admin@example.com");

	const enabled = (await (
		await apiGet("/api/v1/instance/realtime-enabled", admin)
	).json()) as { enabled: boolean };
	expect(enabled.enabled).toBe(true);

	// Unauthenticated callers can still read it (the login screen did).
	const readable = await appFetch("/api/v1/instance/realtime-enabled");
	expect(readable.status).toBe(200);
});

it("keeps the deprecated toggle as a no-op that cannot turn realtime off", async () => {
	const admin = await signUpUser("Admin", "admin@example.com");

	const updated = (await (
		await apiJson(
			"PATCH",
			"/api/v1/instance/realtime",
			{ realtimeEnabled: false },
			admin,
		)
	).json()) as { enabled: boolean };
	expect(updated.enabled).toBe(true);

	const res = await appFetch("/api/v1/realtime", {
		headers: upgrade(admin),
	});
	expect(res.status).toBe(101);
	res.webSocket?.accept();
	res.webSocket?.close();

	// The documented body is still validated.
	const invalid = await apiJson(
		"PATCH",
		"/api/v1/instance/realtime",
		{ realtimeEnabled: "yes" },
		admin,
	);
	expect(invalid.status).toBe(400);
});

it("does not let a non-admin call the deprecated toggle", async () => {
	// The first user is the instance admin; the member is a regular user.
	await signUpUser("Admin", "admin@example.com");
	const member = await signUpUser("Member", "member@example.com");

	const denied = await apiJson(
		"PATCH",
		"/api/v1/instance/realtime",
		{ realtimeEnabled: true },
		member,
	);
	expect(denied.status).toBe(403);
});
