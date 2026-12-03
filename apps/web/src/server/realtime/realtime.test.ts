import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import type { RealtimeEvent } from "@spantail/core";
import { expect, it } from "vitest";

import {
	apiGet,
	apiJson,
	appFetch,
	BASE,
	signUpUser,
} from "../../../test/helpers";

/** A client-side socket that buffers frames and its close event. */
type TestSocket = {
	ws: WebSocket;
	next(): Promise<string>;
	closed: Promise<CloseEvent>;
};

function accept(res: Response): TestSocket {
	const ws = res.webSocket;
	if (!ws) throw new Error(`expected a WebSocket, got ${res.status}`);
	ws.accept();
	const frames: string[] = [];
	let waiting: ((frame: string) => void) | null = null;
	ws.addEventListener("message", (e) => {
		const frame = e.data as string;
		if (waiting) {
			waiting(frame);
			waiting = null;
		} else {
			frames.push(frame);
		}
	});
	const closed = new Promise<CloseEvent>((resolve) => {
		ws.addEventListener("close", resolve);
	});
	return {
		ws,
		next: () => {
			const frame = frames.shift();
			if (frame !== undefined) return Promise.resolve(frame);
			return new Promise((resolve) => {
				waiting = resolve;
			});
		},
		closed,
	};
}

/** Opens a socket on a user's hub directly through the DO stub. */
async function connectHub(userId: string): Promise<TestSocket> {
	const stub = env.USER_HUB.getByName(userId);
	return accept(
		await stub.fetch("https://hub/", { headers: { upgrade: "websocket" } }),
	);
}

const upgradeHeaders = (cookie: string) => ({
	cookie,
	upgrade: "websocket",
	origin: BASE,
});

/** Realtime is off by default; tests exercising the route opt in as admin. */
async function enableRealtime(adminCookie: string): Promise<void> {
	const res = await apiJson(
		"PATCH",
		"/api/v1/instance/realtime",
		{ realtimeEnabled: true },
		adminCookie,
	);
	if (res.status !== 200) {
		throw new Error(`enabling realtime failed with ${res.status}`);
	}
}

async function userId(cookie: string): Promise<string> {
	return (
		(await (await apiGet("/api/v1/me", cookie)).json()) as {
			user: { id: string };
		}
	).user.id;
}

it("relays a published event to every open connection of a user's hub", async () => {
	const a = await connectHub("user-1");
	const b = await connectHub("user-1");

	await env.USER_HUB.getByName("user-1").publish(
		JSON.stringify({ type: "project", workspaceId: "w1" }),
	);

	expect(JSON.parse(await a.next())).toEqual({
		type: "project",
		workspaceId: "w1",
	});
	expect(JSON.parse(await b.next())).toEqual({
		type: "project",
		workspaceId: "w1",
	});
	a.ws.close();
	b.ws.close();
});

it("delivers to connections that outlived the hub's eviction from memory", async () => {
	const stub = env.USER_HUB.getByName("user-1");
	const socket = await connectHub("user-1");
	// Mark the live instance so the test can tell a fresh one apart.
	await runInDurableObject(stub, (hub) => {
		(hub as unknown as { marker?: boolean }).marker = true;
	});

	// Hibernate the sockets and drop the in-memory instance.
	await evictDurableObject(stub);
	await stub.publish(JSON.stringify({ type: "message" }));

	expect(JSON.parse(await socket.next())).toEqual({ type: "message" });
	const marker = await runInDurableObject(
		stub,
		(hub) => (hub as unknown as { marker?: boolean }).marker,
	);
	expect(marker).toBeUndefined();
	socket.ws.close();
});

it("answers ping with pong and schedules no alarm", async () => {
	const stub = env.USER_HUB.getByName("user-1");
	const socket = await connectHub("user-1");
	socket.ws.send("ping");
	expect(await socket.next()).toBe("pong");
	expect(
		await runInDurableObject(stub, (_, state) => state.storage.getAlarm()),
	).toBeNull();
	socket.ws.close();
});

it("closes a connection that sends anything other than ping", async () => {
	const socket = await connectHub("user-1");
	socket.ws.send("hello");
	expect((await socket.closed).code).toBe(1008);
});

it("upgrades a same-origin session caller to a WebSocket", async () => {
	// The first user is the instance admin and can turn realtime on.
	const cookie = await signUpUser("Owner", "owner@example.com");
	await enableRealtime(cookie);
	const res = await appFetch("/api/v1/realtime", {
		headers: upgradeHeaders(cookie),
	});
	expect(res.status).toBe(101);
	const socket = accept(res);
	socket.ws.send("ping");
	expect(await socket.next()).toBe("pong");
	socket.ws.close();
});

it("rejects an unauthenticated subscriber", async () => {
	const res = await appFetch("/api/v1/realtime", {
		headers: { upgrade: "websocket", origin: BASE },
	});
	expect(res.status).toBe(401);
});

it("rejects a request that is not a WebSocket upgrade", async () => {
	const cookie = await signUpUser("Owner", "owner@example.com");
	await enableRealtime(cookie);
	const res = await appFetch("/api/v1/realtime", { headers: { cookie } });
	expect(res.status).toBe(400);
});

it("rejects a cross-origin or origin-less upgrade", async () => {
	const cookie = await signUpUser("Owner", "owner@example.com");
	await enableRealtime(cookie);
	const crossOrigin = await appFetch("/api/v1/realtime", {
		headers: { ...upgradeHeaders(cookie), origin: "https://evil.example" },
	});
	expect(crossOrigin.status).toBe(403);
	const noOrigin = await appFetch("/api/v1/realtime", {
		headers: { cookie, upgrade: "websocket" },
	});
	expect(noOrigin.status).toBe(403);
});

it("rejects an upgrade while realtime is disabled", async () => {
	const cookie = await signUpUser("Owner", "owner@example.com");
	const res = await appFetch("/api/v1/realtime", {
		headers: upgradeHeaders(cookie),
	});
	expect(res.status).toBe(403);
});

it("pushes a workspace write to every member's connection", async () => {
	const admin = await signUpUser("Admin", "admin@example.com");
	await enableRealtime(admin);
	const member = await signUpUser("Member", "member@example.com");
	const ws = (await (
		await apiJson(
			"POST",
			"/api/v1/workspaces",
			{ slug: "acme", name: "Acme", timezone: "Asia/Tokyo" },
			admin,
		)
	).json()) as { id: string };
	await apiJson(
		"POST",
		`/api/v1/workspaces/${ws.id}/members`,
		{ email: "member@example.com" },
		admin,
	);
	const project = (await (
		await apiJson(
			"POST",
			`/api/v1/workspaces/${ws.id}/projects`,
			{
				slug: "spantail",
				name: "Spantail",
				memberUserIds: [await userId(member)],
			},
			admin,
		)
	).json()) as { id: string };

	// The member is listening; the admin's write must surface on their socket.
	const socket = accept(
		await appFetch("/api/v1/realtime", { headers: upgradeHeaders(member) }),
	);

	const created = await apiJson(
		"POST",
		"/api/v1/work-entries",
		{
			workspaceId: ws.id,
			projectId: project.id,
			durationMinutes: 30,
			description: "Logged by the admin",
		},
		admin,
	);
	expect(created.status).toBe(201);

	const event = JSON.parse(await socket.next()) as RealtimeEvent;
	expect(event).toEqual({ type: "work-entry", workspaceId: ws.id });
	socket.ws.close();
});

it("suppresses publishes while realtime is disabled", async () => {
	// Realtime stays off (the default). The route would refuse, so listen on
	// the admin's hub directly through the DO stub.
	const admin = await signUpUser("Admin", "admin@example.com");
	const adminId = await userId(admin);
	const ws = (await (
		await apiJson(
			"POST",
			"/api/v1/workspaces",
			{ slug: "acme", name: "Acme", timezone: "Asia/Tokyo" },
			admin,
		)
	).json()) as { id: string };
	const project = (await (
		await apiJson(
			"POST",
			`/api/v1/workspaces/${ws.id}/projects`,
			{ slug: "spantail", name: "Spantail" },
			admin,
		)
	).json()) as { id: string };

	const socket = await connectHub(adminId);

	const created = await apiJson(
		"POST",
		"/api/v1/work-entries",
		{
			workspaceId: ws.id,
			projectId: project.id,
			durationMinutes: 30,
			description: "Written while realtime is off",
		},
		admin,
	);
	expect(created.status).toBe(201);

	// Give the write's background publish task time to run (an extra API
	// round-trip), then publish a sentinel directly. The first frame must be
	// the sentinel — the write's publish was suppressed by the toggle.
	await apiGet("/api/v1/me", admin);
	await env.USER_HUB.getByName(adminId).publish(
		JSON.stringify({ type: "message" }),
	);
	expect(JSON.parse(await socket.next())).toEqual({ type: "message" });
	socket.ws.close();
});
