import { env } from "cloudflare:workers";
import type { AgentSession, AgentSessionSummary } from "@spantail/core";
import { createDb, schema } from "@spantail/db";
import { expect, it } from "vitest";

import {
	apiGet,
	apiJson,
	issueIngestToken,
	signUpUser,
} from "../../../test/helpers";

async function userId(cookie: string): Promise<string> {
	const me = (await (await apiGet("/api/v2/me", cookie)).json()) as {
		user: { id: string };
	};
	return me.user.id;
}

// The workspace owner (also the instance admin), a project member, and a
// workspace member outside the project.
async function setup() {
	const admin = await signUpUser("Admin", "admin@example.com");
	const member = await signUpUser("Member", "member@example.com");
	const carol = await signUpUser("Carol", "carol@example.com");
	const ws = (await (
		await apiJson(
			"POST",
			"/api/v2/workspaces",
			{ slug: "acme", name: "Acme" },
			admin,
		)
	).json()) as { id: string };
	for (const email of ["member@example.com", "carol@example.com"]) {
		await apiJson(
			"POST",
			`/api/v2/workspaces/${ws.id}/members`,
			{ email },
			admin,
		);
	}
	const project = (await (
		await apiJson(
			"POST",
			`/api/v2/workspaces/${ws.id}/projects`,
			{ slug: "app", name: "App" },
			admin,
		)
	).json()) as { id: string };
	const ids = {
		admin: await userId(admin),
		member: await userId(member),
		carol: await userId(carol),
	};
	await apiJson(
		"POST",
		`/api/v2/projects/${project.id}/members`,
		{ userId: ids.member },
		admin,
	);
	return { admin, member, carol, ws, project, ids };
}

type SessionInsert = typeof schema.agentSessions.$inferInsert;

async function insertSession(
	values: Partial<SessionInsert> & Pick<SessionInsert, "id" | "userId">,
) {
	await createDb(env.DB)
		.insert(schema.agentSessions)
		.values({
			product: "claude_code",
			productSessionId: values.id,
			startedAt: new Date("2026-12-03T10:00:00Z"),
			...values,
		});
}

const usage = (input: number, output: number) => [
	{
		model: "claude-opus-5-5",
		inputTokens: input,
		outputTokens: output,
		cacheReadTokens: 100,
		cacheCreationTokens: 10,
	},
];

async function list(cookie: string, query: string): Promise<AgentSession[]> {
	const res = await apiGet(`/api/v2/agent-sessions?${query}`, cookie);
	expect(res.status).toBe(200);
	return (await res.json()) as AgentSession[];
}

async function summary(
	cookie: string,
	query: string,
): Promise<AgentSessionSummary> {
	const res = await apiGet(`/api/v2/agent-sessions/summary?${query}`, cookie);
	expect(res.status).toBe(200);
	return (await res.json()) as AgentSessionSummary;
}

const ids = (sessions: AgentSession[]) => sessions.map((s) => s.id).sort();

async function seed() {
	const ctx = await setup();
	const { ws, project, ids: u } = ctx;
	// The member's session in the project, with every V2 field known.
	await insertSession({
		id: "s-member",
		userId: u.member,
		workspaceId: ws.id,
		projectId: project.id,
		title: "Fix the login redirect",
		repositoryUrl: "https://github.com/acme/app",
		branches: ["fix/login"],
		refs: ["github:acme/app#12"],
		usage: usage(5, 50),
		agentTimeMs: 90_000,
		startedAt: new Date("2026-12-03T10:00:00Z"),
		endedAt: new Date("2026-12-03T10:30:00Z"),
	});
	// The admin's workspace-level session, quantities unknown.
	await insertSession({
		id: "s-admin",
		userId: u.admin,
		workspaceId: ws.id,
		startedAt: new Date("2026-12-01T10:00:00Z"),
	});
	// Carol's session in a project she is not a member of.
	await insertSession({
		id: "s-carol",
		userId: u.carol,
		workspaceId: ws.id,
		projectId: project.id,
		usage: usage(1, 10),
		startedAt: new Date("2026-12-02T10:00:00Z"),
	});
	// Unclassified sessions: visible only to their user.
	await insertSession({
		id: "u-member",
		userId: u.member,
		title: "Private side project",
	});
	await insertSession({ id: "u-admin", userId: u.admin });
	return ctx;
}

it("lists a workspace's sessions by the caller's access", async () => {
	const { admin, member, carol, ws } = await seed();
	// The owner reads every session in the workspace.
	expect(ids(await list(admin, `workspaceId=${ws.id}`))).toEqual([
		"s-admin",
		"s-carol",
		"s-member",
	]);
	// A project member reads the project's sessions; another member's session
	// without a project stays private.
	expect(ids(await list(member, `workspaceId=${ws.id}`))).toEqual([
		"s-carol",
		"s-member",
	]);
	// Outside the project, only one's own.
	expect(ids(await list(carol, `workspaceId=${ws.id}`))).toEqual(["s-carol"]);
});

it("returns the V2 fields, most recently active first", async () => {
	const { admin, ws } = await seed();
	const sessions = await list(admin, `workspaceId=${ws.id}`);
	expect(sessions.map((s) => s.id)).toEqual(["s-member", "s-carol", "s-admin"]);
	expect(sessions[0]).toEqual({
		id: "s-member",
		product: "claude_code",
		// Inserted directly, without ingest, so it runs as no agent.
		agent: null,
		botName: null,
		productSessionId: "s-member",
		userId: expect.any(String),
		workspaceId: ws.id,
		projectId: expect.any(String),
		title: "Fix the login redirect",
		repositoryUrl: "https://github.com/acme/app",
		branches: ["fix/login"],
		refs: ["github:acme/app#12"],
		usage: usage(5, 50),
		agentTimeMs: 90_000,
		startedAt: "2026-12-03T10:00:00.000Z",
		endedAt: "2026-12-03T10:30:00.000Z",
		hasWorkEntry: false,
	});
	// Unknown quantities are null, not 0.
	const unknown = sessions.find((s) => s.id === "s-admin");
	expect(unknown?.usage).toBeNull();
	expect(unknown?.agentTimeMs).toBeNull();
	// No ingest token or provider account facts leave the server.
	expect(Object.keys(sessions[0] ?? {})).not.toContain("ingestTokenId");
	expect(Object.keys(sessions[0] ?? {})).not.toContain("providerAccount");
});

it("shows a bot's session, with its bot name, to everyone who can see it", async () => {
	const { admin, member, carol, ws, project, ids: u } = await setup();
	// Carol's bot ran a session in the project.
	await insertSession({
		id: "s-bot",
		userId: u.carol,
		workspaceId: ws.id,
		projectId: project.id,
		claimedBotName: "nightly-bot",
	});
	for (const cookie of [admin, member, carol]) {
		const [session] = await list(cookie, `workspaceId=${ws.id}`);
		expect(session).toMatchObject({
			id: "s-bot",
			userId: u.carol,
			botName: "nightly-bot",
		});
	}
});

it("narrows to one user's bot, and groups the summary by bot", async () => {
	const { member, carol, ws, project, ids: u } = await setup();
	await createDb(env.DB).insert(schema.aiAgents).values({
		id: "a-carol",
		userId: u.carol,
		product: "claude_code",
		accountKey: "seat:1",
	});
	for (const [id, bot] of [
		["s-nightly", "nightly-bot"],
		["s-review", "review-bot"],
		["s-plain", null],
	] as const) {
		await insertSession({
			id,
			userId: u.carol,
			workspaceId: ws.id,
			projectId: project.id,
			agentId: "a-carol",
			claimedBotName: bot,
			usage: usage(1, 2),
		});
	}
	expect(
		ids(
			await list(
				member,
				`workspaceId=${ws.id}&userId=${u.carol}&botName=nightly-bot`,
			),
		),
	).toEqual(["s-nightly"]);
	// In Other too.
	await insertSession({
		id: "s-other-bot",
		userId: u.carol,
		claimedBotName: "nightly-bot",
	});
	await insertSession({ id: "s-other", userId: u.carol });
	expect(
		ids(await list(carol, "destination=other&botName=nightly-bot")),
	).toEqual(["s-other-bot"]);
	// Grouped by bot, each group names the bot and its user (none: null).
	const res = await apiGet(
		`/api/v2/agent-sessions/summary?workspaceId=${ws.id}&projectId=${project.id}&groupBy=bot`,
		member,
	);
	const summary = (await res.json()) as AgentSessionSummary;
	expect(summary.groups.map((group) => group.key)).toEqual([
		{ botName: "nightly-bot", userId: u.carol },
		{ botName: "review-bot", userId: u.carol },
		{ botName: null, userId: u.carol },
	]);
});

it("filters by project, agent, and date range", async () => {
	const { admin, ws, project } = await seed();
	expect(
		ids(await list(admin, `workspaceId=${ws.id}&projectId=${project.id}`)),
	).toEqual(["s-carol", "s-member"]);
	expect(
		ids(await list(admin, `workspaceId=${ws.id}&product=claude_code`)),
	).toHaveLength(3);
	expect(
		ids(
			await list(admin, `workspaceId=${ws.id}&from=2026-12-02&to=2026-12-02`),
		),
	).toEqual(["s-carol"]);
	expect(
		ids(await list(admin, `workspaceId=${ws.id}&limit=1&offset=1`)),
	).toEqual(["s-carol"]);
});

it("shows unclassified sessions only to their user", async () => {
	const { admin, member, carol } = await seed();
	expect(ids(await list(member, "destination=other"))).toEqual(["u-member"]);
	// The instance admin sees only their own, not the member's.
	expect(ids(await list(admin, "destination=other"))).toEqual(["u-admin"]);
	expect(await list(carol, "destination=other")).toEqual([]);

	const own = await apiGet("/api/v2/agent-sessions/u-member", member);
	expect(own.status).toBe(200);
	expect(((await own.json()) as AgentSession).title).toBe(
		"Private side project",
	);
	// Not even the instance admin can read it, title included.
	expect((await apiGet("/api/v2/agent-sessions/u-member", admin)).status).toBe(
		404,
	);
});

it("reads one session under the same access as the list", async () => {
	const { admin, member, carol, ws } = await seed();
	expect((await apiGet("/api/v2/agent-sessions/s-admin", admin)).status).toBe(
		200,
	);
	expect((await apiGet("/api/v2/agent-sessions/s-admin", member)).status).toBe(
		404,
	);
	expect((await apiGet("/api/v2/agent-sessions/s-member", member)).status).toBe(
		200,
	);
	expect((await apiGet("/api/v2/agent-sessions/s-member", carol)).status).toBe(
		404,
	);
	expect((await apiGet("/api/v2/agent-sessions/nope", admin)).status).toBe(404);
	// A user outside the workspace learns nothing either.
	const dave = await signUpUser("Dave", "dave@example.com");
	expect((await apiGet("/api/v2/agent-sessions/s-member", dave)).status).toBe(
		404,
	);
	expect(
		(await apiGet(`/api/v2/agent-sessions?workspaceId=${ws.id}`, dave)).status,
	).toBe(404);
});

// One group over everything (no groupBy): its figures.
const whole = (s: AgentSessionSummary) => {
	const [group] = s.groups;
	if (!group) return { sessionCount: 0 };
	const { key: _key, byAgent: _byAgent, ...figures } = group;
	return figures;
};

it("never adds an unknown quantity as 0 in the summary", async () => {
	const { admin, member, ws } = await seed();
	const all = await summary(admin, `workspaceId=${ws.id}`);
	expect(whole(all)).toEqual({
		sessionCount: 3,
		unknownTokensCount: 1,
		agentTimeMs: 90_000,
		unknownAgentTimeCount: 2,
	});
	// Tokens only per agent; these sessions are tied to no agent yet.
	expect(all.groups[0]?.byAgent).toEqual([
		{
			agentId: null,
			sessionCount: 3,
			unknownTokensCount: 1,
			agentTimeMs: 90_000,
			unknownAgentTimeCount: 2,
			tokens: {
				inputTokens: 6,
				outputTokens: 60,
				cacheReadTokens: 200,
				cacheCreationTokens: 20,
				totalTokens: 286,
			},
		},
	]);
	// Every quantity unknown: the figures are unknown, not 0.
	const other = await summary(admin, "destination=other");
	expect(whole(other)).toEqual({
		sessionCount: 1,
		unknownTokensCount: 1,
		agentTimeMs: null,
		unknownAgentTimeCount: 1,
	});
	expect(other.groups[0]?.byAgent[0]?.tokens).toBeNull();
	// The summary follows the same access as the list.
	expect(
		whole(await summary(member, `workspaceId=${ws.id}`)).sessionCount,
	).toBe(2);
	expect(
		(await summary(member, `workspaceId=${ws.id}&from=2030-01-01`)).groups,
	).toEqual([]);
});

it("groups the summary by the keys asked for, and rejects others", async () => {
	const { admin, ws, ids: u } = await seed();
	const byUser = await summary(admin, `workspaceId=${ws.id}&groupBy=user`);
	// One group per user, each one session; together the whole workspace.
	expect(byUser.groups.map((g) => g.sessionCount)).toEqual([1, 1, 1]);
	expect(new Set(byUser.groups.map((g) => g.key.userId)).size).toBe(3);
	expect(byUser.groups.map((g) => g.key.userId)).toContain(u.admin);
	for (const groupBy of ["user,user", "a,b", "agent,date,user,bot,project"]) {
		expect(
			(
				await apiGet(
					`/api/v2/agent-sessions/summary?workspaceId=${ws.id}&groupBy=${groupBy}`,
					admin,
				)
			).status,
		).toBe(400);
	}
});

it("narrows to one user's sessions", async () => {
	const { admin, ws, ids: u } = await seed();
	expect(
		ids(await list(admin, `workspaceId=${ws.id}&userId=${u.member}`)),
	).toEqual(["s-member"]);
	expect(
		whole(await summary(admin, `workspaceId=${ws.id}&userId=${u.admin}`))
			.sessionCount,
	).toBe(1);
});

it("keeps tokens per agent by day in the viewer's timezone", async () => {
	const { member, ws, ids: u } = await seed();
	const db = createDb(env.DB);
	await db.insert(schema.aiAgents).values([
		{
			id: "a-seat",
			userId: u.member,
			product: "claude_code",
			accountKey: "seat:1",
		},
		{
			id: "a-codex",
			userId: u.member,
			product: "codex",
			accountKey: "api_key",
		},
	]);
	await env.DB.prepare("update agent_sessions set agent_id = ? where id = ?")
		.bind("a-seat", "s-member")
		.run();
	// Late on Dec 3 in Tokyo is already Dec 4 there: the day follows the
	// session's start in the viewer's timezone.
	await insertSession({
		id: "s-member-2",
		userId: u.member,
		workspaceId: ws.id,
		agentId: "a-seat",
		usage: usage(1, 2),
		startedAt: new Date("2026-12-03T16:00:00Z"),
	});
	// Usage unknown: the agent's tokens are unknown, not 0.
	await insertSession({
		id: "s-codex",
		userId: u.member,
		workspaceId: ws.id,
		product: "codex",
		agentId: "a-codex",
	});
	await apiJson("PATCH", "/api/v2/me", { timezone: "Asia/Tokyo" }, member);

	const res = await apiGet(
		`/api/v2/agent-sessions/summary?workspaceId=${ws.id}&userId=${u.member}&groupBy=date`,
		member,
	);
	expect(res.status).toBe(200);
	const summary = (await res.json()) as AgentSessionSummary;
	const totals = (input: number, output: number) => ({
		inputTokens: input,
		outputTokens: output,
		cacheReadTokens: 100,
		cacheCreationTokens: 10,
		totalTokens: input + output + 110,
	});
	// Each day's tokens stay per agent; the unknown-usage session is counted,
	// not added as 0, and its day counts all the same.
	expect(
		summary.groups.map((group) => ({
			date: group.key.date,
			sessionCount: group.sessionCount,
			unknownTokensCount: group.unknownTokensCount,
			byAgent: group.byAgent.map((row) => [row.agentId, row.tokens]),
		})),
	).toEqual([
		{
			date: "2026-12-03",
			sessionCount: 2,
			unknownTokensCount: 1,
			byAgent: [
				["a-codex", null],
				["a-seat", totals(5, 50)],
			],
		},
		{
			date: "2026-12-04",
			sessionCount: 1,
			unknownTokensCount: 0,
			byAgent: [["a-seat", totals(1, 2)]],
		},
	]);
});

it("lists sessions most recently started first on request", async () => {
	const { member, ws, ids: u } = await seed();
	// Started first but active last.
	await insertSession({
		id: "s-long",
		userId: u.member,
		workspaceId: ws.id,
		startedAt: new Date("2026-12-01T10:00:00Z"),
		endedAt: new Date("2026-12-05T10:00:00Z"),
	});
	const order = async (sort: string) =>
		(
			(await (
				await apiGet(
					`/api/v2/agent-sessions?workspaceId=${ws.id}&userId=${u.member}${sort}`,
					member,
				)
			).json()) as AgentSession[]
		).map((s) => s.id);
	expect((await order(""))[0]).toBe("s-long");
	expect((await order("&sort=started")).at(-1)).toBe("s-long");
});

it("requires exactly one of a workspace or the unclassified scope", async () => {
	const { admin, ws, project } = await seed();
	for (const query of [
		"",
		`workspaceId=${ws.id}&destination=other`,
		`destination=other&projectId=${project.id}`,
		`workspaceId=${ws.id}&product=cursor`,
	]) {
		expect(
			(await apiGet(`/api/v2/agent-sessions?${query}`, admin)).status,
		).toBe(400);
	}
});

// One of the member's machines sent two sessions (one in the workspace, one
// unclassified); another machine sent a third.
async function seedMachines() {
	const ctx = await seed();
	const lost = await issueIngestToken(ctx.member, "lost-mac");
	const other = await issueIngestToken(ctx.member, "desk-mac");
	await insertSession({
		id: "m-ws",
		userId: ctx.ids.member,
		ingestTokenId: lost.tokenId,
		workspaceId: ctx.ws.id,
		projectId: ctx.project.id,
	});
	await insertSession({
		id: "m-unclassified",
		userId: ctx.ids.member,
		ingestTokenId: lost.tokenId,
	});
	await insertSession({
		id: "m-other",
		userId: ctx.ids.member,
		ingestTokenId: other.tokenId,
	});
	return { ...ctx, lost, other };
}

const deleteSessions = (cookie: string, body: unknown) =>
	apiJson("POST", "/api/v2/agent-sessions/delete", body, cookie);

it("lists and counts what one connected machine sent, for its user only", async () => {
	const { admin, member, lost } = await seedMachines();
	expect(ids(await list(member, `ingestTokenId=${lost.tokenId}`))).toEqual([
		"m-unclassified",
		"m-ws",
	]);
	expect(
		whole(await summary(member, `ingestTokenId=${lost.tokenId}`)).sessionCount,
	).toBe(2);
	// Another user's token is not found, admins included.
	expect(
		(
			await apiGet(
				`/api/v2/agent-sessions?ingestTokenId=${lost.tokenId}`,
				admin,
			)
		).status,
	).toBe(404);

	const machines = (await (
		await apiGet("/api/v2/ingest-tokens", member)
	).json()) as Array<{ machineName: string; sessionCount: number }>;
	expect(machines.map((m) => [m.machineName, m.sessionCount])).toEqual([
		["lost-mac", 2],
		["desk-mac", 1],
	]);
});

it("deletes one machine's sessions, also after its token is revoked", async () => {
	const { member, lost } = await seedMachines();
	await apiJson(
		"DELETE",
		`/api/v2/ingest-tokens/${lost.tokenId}`,
		undefined,
		member,
	);
	// A revoked machine is listed only while it still carries sessions.
	const listed = async () =>
		(
			(await (
				await apiGet("/api/v2/ingest-tokens?includeRevoked=true", member)
			).json()) as Array<{ machineName: string; revokedAt: string | null }>
		).map((m) => [m.machineName, m.revokedAt !== null]);
	expect(await listed()).toEqual([
		["lost-mac", true],
		["desk-mac", false],
	]);
	expect(
		(
			(await (
				await apiGet("/api/v2/ingest-tokens", member)
			).json()) as unknown[]
		).length,
	).toBe(1);

	const res = await deleteSessions(member, { ingestTokenId: lost.tokenId });
	expect(res.status).toBe(200);
	expect(await res.json()).toEqual({ count: 2 });
	expect(await list(member, `ingestTokenId=${lost.tokenId}`)).toEqual([]);
	expect(ids(await list(member, "destination=other"))).toEqual([
		"m-other",
		"u-member",
	]);
	expect(await listed()).toEqual([["desk-mac", false]]);
});

it("deletes only the caller's own sessions, all or nothing", async () => {
	const { admin, member, other } = await seedMachines();
	// The workspace owner cannot delete a member's session.
	expect((await deleteSessions(admin, { ids: ["s-member"] })).status).toBe(404);
	// One foreign id rejects the whole request.
	expect(
		(await deleteSessions(member, { ids: ["s-member", "s-carol"] })).status,
	).toBe(404);
	expect((await apiGet("/api/v2/agent-sessions/s-member", member)).status).toBe(
		200,
	);
	// Another user's machine is not found.
	expect(
		(await deleteSessions(admin, { ingestTokenId: other.tokenId })).status,
	).toBe(404);
	expect((await deleteSessions(member, {})).status).toBe(400);

	const res = await deleteSessions(member, { ids: ["s-member", "u-member"] });
	expect(await res.json()).toEqual({ count: 2 });
	expect((await apiGet("/api/v2/agent-sessions/s-member", member)).status).toBe(
		404,
	);
});

it("deletes a session its user's bot ran, keeping the work entries linked to it", async () => {
	const { admin, member, ws, project, ids: u } = await setup();
	await insertSession({
		id: "s-bot",
		userId: u.member,
		workspaceId: ws.id,
		projectId: project.id,
		claimedBotName: "nightly-bot",
	});
	const db = createDb(env.DB);
	await db.insert(schema.agentSessionEvents).values({
		id: "ev-1",
		agentSessionId: "s-bot",
		workspaceId: ws.id,
		requestId: "req-1",
		timestamp: new Date("2026-12-03T10:01:00Z"),
		model: "claude-sonnet",
		inputTokens: 1,
		outputTokens: 1,
		cacheReadTokens: 0,
		cacheCreationTokens: 0,
	});
	const entry = (await (
		await apiJson(
			"POST",
			"/api/v2/work-entries",
			{
				workspaceId: ws.id,
				projectId: project.id,
				entryDate: "2026-12-03",
				durationMinutes: 30,
				description: "Reviewed the bot's run",
				agentSessionIds: ["s-bot"],
			},
			member,
		)
	).json()) as { id: string };

	// The workspace owner reads the session but cannot delete it.
	expect((await apiGet("/api/v2/agent-sessions/s-bot", admin)).status).toBe(
		200,
	);
	expect((await deleteSessions(admin, { ids: ["s-bot"] })).status).toBe(404);

	const res = await deleteSessions(member, { ids: ["s-bot"] });
	expect(await res.json()).toEqual({ count: 1 });
	expect((await apiGet("/api/v2/agent-sessions/s-bot", member)).status).toBe(
		404,
	);
	expect(await db.select().from(schema.agentSessionEvents)).toEqual([]);
	// The work entry stays; only its link to the session is gone.
	expect(await db.select().from(schema.workEntryAgentEntries)).toEqual([]);
	expect(
		(await apiGet(`/api/v2/work-entries/${entry.id}`, member)).status,
	).toBe(200);
});

it("does not delete sessions in an archived workspace", async () => {
	const { admin, member, ws } = await seedMachines();
	await apiJson(
		"PATCH",
		`/api/v2/workspaces/${ws.id}`,
		{ archived: true },
		admin,
	);
	expect((await deleteSessions(member, { ids: ["s-member"] })).status).toBe(
		409,
	);
	expect((await deleteSessions(member, { ids: ["u-member"] })).status).toBe(
		200,
	);
});

it("deletes the largest accepted batch of ids within D1's parameter cap", async () => {
	const { member, ids: u } = await setup();
	const batch = Array.from({ length: 100 }, (_, i) => `bulk-${i}`);
	for (const id of batch) await insertSession({ id, userId: u.member });
	const res = await deleteSessions(member, { ids: batch });
	expect(res.status).toBe(200);
	expect(await res.json()).toEqual({ count: 100 });
});
