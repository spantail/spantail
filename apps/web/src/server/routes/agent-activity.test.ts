import { env } from "cloudflare:workers";
import type { AgentActivity } from "@spantail/core";
import { createDb, schema } from "@spantail/db";
import { expect, it } from "vitest";

import { apiGet, apiJson, signUpUser } from "../../../test/helpers";

async function userId(cookie: string): Promise<string> {
	const me = (await (await apiGet("/api/v2/me", cookie)).json()) as {
		user: { id: string };
	};
	return me.user.id;
}

async function createWorkspace(cookie: string, slug: string) {
	return (await (
		await apiJson("POST", "/api/v2/workspaces", { slug, name: slug }, cookie)
	).json()) as { id: string };
}

const usage = (input: number, output: number) => [
	{
		model: "claude-opus-5-5",
		inputTokens: input,
		outputTokens: output,
		cacheReadTokens: 100,
		cacheCreationTokens: 10,
	},
	{
		model: "claude-haiku-5-5",
		inputTokens: 1,
		outputTokens: 1,
		cacheReadTokens: 0,
		cacheCreationTokens: 0,
	},
];

async function setup() {
	const admin = await signUpUser("Admin", "admin@example.com");
	const member = await signUpUser("Member", "member@example.com");
	const ws = await createWorkspace(admin, "acme");
	// A workspace the member is not a member of (left, or never joined).
	const foreign = await createWorkspace(admin, "globex");
	await apiJson(
		"POST",
		`/api/v2/workspaces/${ws.id}/members`,
		{ email: "member@example.com" },
		admin,
	);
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
	await env.DB.prepare("update user set timezone = ? where id = ?")
		.bind("Asia/Tokyo", ids.member)
		.run();
	await db.insert(schema.aiAgents).values([
		{
			id: "a-seat",
			userId: ids.member,
			product: "claude_code",
			accountKey: "seat:acct-1",
		},
		{
			id: "a-codex",
			userId: ids.member,
			product: "codex",
			accountKey: "unknown",
		},
		{
			id: "a-admin",
			userId: ids.admin,
			product: "claude_code",
			accountKey: "unknown",
		},
	]);
	const session = (
		id: string,
		values: Partial<typeof schema.agentSessions.$inferInsert>,
	) => ({
		id,
		userId: ids.member,
		agentId: "a-seat",
		product: "claude_code" as const,
		externalSessionId: id,
		// 2026-12-03 19:00 in Tokyo.
		startedAt: new Date("2026-12-03T10:00:00Z"),
		...values,
	});
	await db.insert(schema.agentSessions).values([
		session("s1", { workspaceId: ws.id, usage: usage(5, 50) }),
		// Same day and agent, tokens unknown: left out, not added as 0.
		session("s2", {
			workspaceId: ws.id,
			usage: null,
			startedAt: new Date("2026-12-03T11:00:00Z"),
		}),
		// 2026-12-04 05:00 in Tokyo, still 12-03 in UTC; in a project.
		session("s3", {
			workspaceId: ws.id,
			projectId: project.id,
			usage: usage(7, 70),
			startedAt: new Date("2026-12-03T20:00:00Z"),
		}),
		// Other, through a bot, as another agent.
		session("s4", {
			agentId: "a-codex",
			product: "codex",
			claimedBotName: "docs-bot",
			usage: usage(2, 20),
		}),
		// Only unknown tokens in its group.
		session("s5", { agentId: "a-codex", product: "codex", usage: null }),
		// A workspace the member is not a member of.
		session("s6", { workspaceId: foreign.id, usage: usage(9, 9) }),
		// Before the range (2026-11-30 in Tokyo).
		session("s7", {
			workspaceId: ws.id,
			usage: usage(9, 9),
			startedAt: new Date("2026-11-30T10:00:00Z"),
		}),
		// Another user's session in the shared workspace.
		session("s8", {
			userId: ids.admin,
			agentId: "a-admin",
			workspaceId: ws.id,
			usage: usage(9, 9),
		}),
	]);
	return { admin, member, ws, project };
}

async function activity(cookie: string, query: string) {
	const res = await apiGet(`/api/v2/agent-activity?${query}`, cookie);
	expect(res.status).toBe(200);
	return (await res.json()) as AgentActivity;
}

const byKey = (data: AgentActivity) =>
	[...data.rows].sort((a, b) =>
		`${a.agentId}${a.date}${a.botName}`.localeCompare(
			`${b.agentId}${b.date}${b.botName}`,
		),
	);

it("groups the caller's own tokens by destination, project, agent, bot, and local day", async () => {
	const { member, ws, project } = await setup();
	const data = await activity(member, "from=2026-12-01&to=2026-12-31");
	expect(byKey(data)).toEqual([
		{
			workspaceId: null,
			projectId: null,
			agentId: "a-codex",
			botName: "docs-bot",
			date: "2026-12-03",
			inputTokens: 3,
			outputTokens: 21,
			unknownTokens: false,
		},
		{
			workspaceId: null,
			projectId: null,
			agentId: "a-codex",
			botName: null,
			date: "2026-12-03",
			inputTokens: null,
			outputTokens: null,
			unknownTokens: true,
		},
		{
			workspaceId: ws.id,
			projectId: null,
			agentId: "a-seat",
			botName: null,
			date: "2026-12-03",
			inputTokens: 6,
			outputTokens: 51,
			unknownTokens: true,
		},
		{
			workspaceId: ws.id,
			projectId: project.id,
			agentId: "a-seat",
			botName: null,
			date: "2026-12-04",
			inputTokens: 8,
			outputTokens: 71,
			unknownTokens: false,
		},
	]);
	expect(data.agents.map((a) => a.id).sort()).toEqual(["a-codex", "a-seat"]);
	expect(data.agents.find((a) => a.id === "a-seat")).toEqual({
		id: "a-seat",
		product: "claude_code",
		kind: "seat",
		name: null,
		ordinal: null,
	});
});

it("never shows another user's activity, admins included", async () => {
	const { admin } = await setup();
	const data = await activity(admin, "from=2026-12-01&to=2026-12-31");
	expect(data.rows.map((r) => r.agentId)).toEqual(["a-admin"]);
	expect(data.agents.map((a) => a.id)).toEqual(["a-admin"]);
});

it("matches the range in the caller's timezone", async () => {
	const { member } = await setup();
	const data = await activity(member, "from=2026-12-04&to=2026-12-04");
	expect(data.rows.map((r) => r.date)).toEqual(["2026-12-04"]);
});

it("rejects a missing or reversed range", async () => {
	const { member } = await setup();
	for (const query of ["from=2026-12-01", "from=2026-12-02&to=2026-12-01"]) {
		const res = await apiGet(`/api/v2/agent-activity?${query}`, member);
		expect(res.status).toBe(400);
	}
});
