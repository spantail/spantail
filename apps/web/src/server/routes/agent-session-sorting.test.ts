import { env } from "cloudflare:workers";
import type { AgentSession } from "@spantail/core";
import { createDb, schema } from "@spantail/db";
import { expect, it } from "vitest";

import { apiGet, apiJson, signUpUser } from "../../../test/helpers";

async function userId(cookie: string): Promise<string> {
	const me = (await (await apiGet("/api/v2/me", cookie)).json()) as {
		user: { id: string };
	};
	return me.user.id;
}

// The instance admin owns the workspace; the member is a plain member.
async function setup() {
	const admin = await signUpUser("Admin", "admin@example.com");
	const member = await signUpUser("Member", "member@example.com");
	const ws = (await (
		await apiJson(
			"POST",
			"/api/v2/workspaces",
			{ slug: "acme", name: "Acme" },
			admin,
		)
	).json()) as { id: string };
	await apiJson(
		"POST",
		`/api/v2/workspaces/${ws.id}/members`,
		{ email: "member@example.com" },
		admin,
	);
	const foreign = (await (
		await apiJson(
			"POST",
			"/api/v2/workspaces",
			{ slug: "globex", name: "Globex" },
			admin,
		)
	).json()) as { id: string };
	const project = (await (
		await apiJson(
			"POST",
			`/api/v2/workspaces/${ws.id}/projects`,
			{ slug: "app", name: "App" },
			admin,
		)
	).json()) as { id: string };
	const ids = { admin: await userId(admin), member: await userId(member) };
	const db = createDb(env.DB);
	await db.insert(schema.aiAgents).values([
		{
			id: "a-admin",
			userId: ids.admin,
			product: "claude_code",
			accountKey: "unknown",
		},
		{
			id: "a-member",
			userId: ids.member,
			product: "claude_code",
			accountKey: "unknown",
		},
	]);
	return { admin, member, ws, foreign, project, ids, db };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

async function insertSession(
	ctx: Ctx,
	id: string,
	values: Partial<typeof schema.agentSessions.$inferInsert> = {},
) {
	await ctx.db.insert(schema.agentSessions).values({
		id,
		userId: ctx.ids.member,
		agentId: "a-member",
		product: "claude_code",
		productSessionId: id,
		startedAt: new Date("2026-12-03T10:00:00Z"),
		...values,
	});
}

// The Agent activity page's session lists read the caller's own sessions.
const SESSIONS = "/api/v2/agent-sessions?from=2026-12-01&to=2026-12-31";

async function listIds(cookie: string, query = "") {
	const res = await apiGet(`${SESSIONS}${query}`, cookie);
	expect(res.status).toBe(200);
	return ((await res.json()) as AgentSession[]).map((s) => s.id).sort();
}

async function getSession(ctx: Ctx, id: string) {
	const rows = await ctx.db.select().from(schema.agentSessions);
	return rows.find((row) => row.id === id);
}

it("lists the caller's own sessions by destination, agent, and bot", async () => {
	const ctx = await setup();
	await insertSession(ctx, "s-ws", { workspaceId: ctx.ws.id });
	await insertSession(ctx, "s-other", { claimedBotName: "docs-bot" });
	await insertSession(ctx, "s-foreign", { workspaceId: ctx.foreign.id });
	await insertSession(ctx, "s-admin", {
		userId: ctx.ids.admin,
		agentId: "a-admin",
		workspaceId: ctx.ws.id,
	});
	expect(await listIds(ctx.member, "&scope=mine")).toEqual(["s-other", "s-ws"]);
	expect(await listIds(ctx.member, "&destination=other")).toEqual(["s-other"]);
	expect(
		await listIds(
			ctx.member,
			`&workspaceId=${ctx.ws.id}&userId=${ctx.ids.member}`,
		),
	).toEqual(["s-ws"]);
	expect(
		(await apiGet(`${SESSIONS}&workspaceId=${ctx.foreign.id}`, ctx.member))
			.status,
	).not.toBe(200);
	expect(await listIds(ctx.member, "&scope=mine&botName=docs-bot")).toEqual([
		"s-other",
	]);
	expect(await listIds(ctx.member, "&scope=mine&agentId=a-admin")).toEqual([]);
	// An admin's own are only their own, never the member's.
	expect(await listIds(ctx.admin, "&scope=mine")).toEqual(["s-admin"]);
});

it("lists a workspace's sessions of one project or of no project", async () => {
	const ctx = await setup();
	await insertSession(ctx, "s-project", {
		workspaceId: ctx.ws.id,
		projectId: ctx.project.id,
	});
	await insertSession(ctx, "s-none", { workspaceId: ctx.ws.id });
	const ws = `&workspaceId=${ctx.ws.id}`;
	expect(
		await listIds(ctx.member, `${ws}&projectId=${ctx.project.id}`),
	).toEqual(["s-project"]);
	expect(await listIds(ctx.member, `${ws}&noProject=true`)).toEqual(["s-none"]);
	// noProject needs the workspace, and excludes projectId.
	for (const query of [
		"&scope=mine&noProject=true",
		"&destination=other&noProject=true",
		`${ws}&projectId=${ctx.project.id}&noProject=true`,
	]) {
		expect((await apiGet(`${SESSIONS}${query}`, ctx.member)).status).toBe(400);
	}
});

it("marks the caller's sessions that have a linked work entry", async () => {
	const ctx = await setup();
	await insertSession(ctx, "s-ws", { workspaceId: ctx.ws.id });
	const entry = { id: "we-1" };
	await ctx.db.insert(schema.workEntries).values({
		id: entry.id,
		workspaceId: ctx.ws.id,
		projectId: ctx.project.id,
		userId: ctx.ids.member,
		entryDate: "2026-12-03",
		durationMinutes: 30,
		description: "Fix the login",
	});
	await ctx.db
		.insert(schema.workEntryAgentEntries)
		.values({ workEntryId: entry.id, agentSessionId: "s-ws" });
	// The session list marks the session as having a work entry.
	await insertSession(ctx, "s-bare", { workspaceId: ctx.ws.id });
	const list = (await (
		await apiGet(`${SESSIONS}&scope=mine`, ctx.member)
	).json()) as AgentSession[];
	expect(Object.fromEntries(list.map((s) => [s.id, s.hasWorkEntry]))).toEqual({
		"s-ws": true,
		"s-bare": false,
	});
});

it("assigns the caller's own session in Other to a workspace", async () => {
	const ctx = await setup();
	await insertSession(ctx, "s-other");
	await ctx.db.insert(schema.agentSessionEvents).values({
		id: "e1",
		agentSessionId: "s-other",
		requestId: "r1",
		timestamp: new Date("2026-12-03T10:00:00Z"),
		model: "m",
		inputTokens: 1,
		outputTokens: 1,
		cacheReadTokens: 0,
		cacheCreationTokens: 0,
	});
	await insertSession(ctx, "s-ws", { workspaceId: ctx.ws.id });
	const assign = (cookie: string, id: string, body: object) =>
		apiJson("POST", `/api/v2/agent-sessions/${id}/assign`, body, cookie);

	// Not the caller's, not in Other, or a workspace they are not a member of.
	expect(
		(await assign(ctx.admin, "s-other", { workspaceId: ctx.ws.id })).status,
	).toBe(404);
	expect(
		(await assign(ctx.member, "s-ws", { workspaceId: ctx.ws.id })).status,
	).toBe(404);
	expect(
		(await assign(ctx.member, "s-other", { workspaceId: ctx.foreign.id }))
			.status,
	).toBe(400);

	const res = await assign(ctx.member, "s-other", {
		workspaceId: ctx.ws.id,
		projectId: ctx.project.id,
	});
	expect(res.status).toBe(204);
	const row = await getSession(ctx, "s-other");
	expect(row).toMatchObject({
		workspaceId: ctx.ws.id,
		projectId: ctx.project.id,
		destinationSource: "assigned",
	});
	const [event] = await ctx.db.select().from(schema.agentSessionEvents);
	expect(event?.workspaceId).toBe(ctx.ws.id);
});

it("links a repository from Other under the mapping's permissions", async () => {
	const ctx = await setup();
	const repo = "https://github.com/acme/app";
	const admin = { userId: ctx.ids.admin, agentId: "a-admin" };
	await insertSession(ctx, "a-1", { ...admin, repositoryUrl: repo });
	await insertSession(ctx, "a-2", { ...admin, repositoryUrl: repo });
	// In Other by an explicit destination: the client chose otherwise.
	await insertSession(ctx, "a-explicit", {
		...admin,
		repositoryUrl: repo,
		destinationSource: "explicit",
	});
	await insertSession(ctx, "a-elsewhere", {
		...admin,
		repositoryUrl: "https://github.com/acme/other",
	});
	await insertSession(ctx, "a-norepo", admin);
	// The member's session of the same repository stays in their Other.
	await insertSession(ctx, "m-1", { repositoryUrl: repo });
	const link = (cookie: string, id: string) =>
		apiJson(
			"POST",
			`/api/v2/agent-sessions/${id}/link-repository`,
			{ projectId: ctx.project.id },
			cookie,
		);

	// A plain member may not edit the mapping.
	expect((await link(ctx.member, "m-1")).status).toBe(403);
	expect((await link(ctx.admin, "a-norepo")).status).toBe(400);

	const res = await link(ctx.admin, "a-1");
	expect(res.status).toBe(200);
	expect(await res.json()).toEqual({ moved: 2 });
	for (const id of ["a-1", "a-2"]) {
		expect(await getSession(ctx, id)).toMatchObject({
			workspaceId: ctx.ws.id,
			projectId: ctx.project.id,
			destinationSource: "mapping",
		});
	}
	for (const id of ["a-explicit", "a-elsewhere", "m-1"]) {
		expect((await getSession(ctx, id))?.workspaceId).toBeNull();
	}
	const mappings = await ctx.db.select().from(schema.githubRepoMappings);
	expect(mappings.map((m) => m.repoFullName)).toEqual(["acme/app"]);
	// The repository is mapped now.
	expect((await link(ctx.admin, "a-explicit")).status).toBe(409);
});
