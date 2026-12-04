import { expect, it } from "vitest";

import {
	apiGet,
	apiJson,
	appFetch,
	insertV1Agent,
	insertV1AgentEntry,
	signUpUser,
} from "../../../test/helpers";

async function setup() {
	const admin = await signUpUser("Admin", "admin@example.com");
	const member = await signUpUser("Member", "member@example.com");
	const ws = (await (
		await apiJson(
			"POST",
			"/api/v1/workspaces",
			{ slug: "acme", name: "Acme" },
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
			{ slug: "spantail", name: "Spantail" },
			admin,
		)
	).json()) as { id: string };
	const members = (await (
		await apiGet(`/api/v1/workspaces/${ws.id}/members`, admin)
	).json()) as Array<{ userId: string; email: string }>;
	const memberId = members.find(
		(m) => m.email === "member@example.com",
	)?.userId;
	return { admin, member, ws, project, memberId };
}

it("lists sessions by last activity, not start time", async () => {
	const { admin, ws } = await setup();
	const agentId = await insertV1Agent(admin);

	const hoursAgo = (n: number) =>
		new Date(Date.now() - n * 3_600_000).toISOString();
	// Started first but active most recently: must lead the list.
	await insertV1AgentEntry(agentId, {
		workspaceId: ws.id,
		sessionId: "s-early",
		durationMinutes: 120,
		startedAt: hoursAgo(3),
		endedAt: hoursAgo(1),
	});
	// No endedAt: last activity falls back to startedAt.
	await insertV1AgentEntry(agentId, {
		workspaceId: ws.id,
		sessionId: "s-late",
		durationMinutes: 0,
		startedAt: hoursAgo(2),
	});
	await insertV1AgentEntry(agentId, {
		workspaceId: ws.id,
		sessionId: "s-mid",
		durationMinutes: 15,
		startedAt: hoursAgo(2.5),
		endedAt: hoursAgo(2.25),
	});

	const list = (await (
		await apiGet(`/api/v1/agent-entries?workspaceId=${ws.id}`, admin)
	).json()) as Array<{
		sessionId: string;
		activeDurationMinutes: number | null;
	}>;
	expect(list.map((e) => e.sessionId)).toEqual(["s-early", "s-late", "s-mid"]);
	// Summary-path sessions carry no events, so no active duration is derived.
	expect(list.map((e) => e.activeDurationMinutes)).toEqual([null, null, null]);
});

it("derives an agent session's day in the viewer's timezone", async () => {
	const { admin, ws, project } = await setup();
	const agentId = await insertV1Agent(admin);
	// 2026-06-01T15:30Z is still 2026-06-01 in UTC but already 2026-06-02 00:30
	// in Asia/Tokyo — agent entries store only the instant, so the calendar day
	// is a read-time projection in the viewer's timezone.
	await insertV1AgentEntry(agentId, {
		workspaceId: ws.id,
		sessionId: "s1",
		projectId: project.id,
		durationMinutes: 30,
		startedAt: "2026-06-01T15:30:00.000Z",
	});

	// Default viewer (no timezone set → UTC fallback): lands on 2026-06-01.
	const utcList = (await (
		await apiGet(`/api/v1/agent-entries?workspaceId=${ws.id}`, admin)
	).json()) as Array<{ entryDate: string }>;
	expect(utcList[0]?.entryDate).toBe("2026-06-01");

	// Same session, viewed after setting Asia/Tokyo: rolls into 2026-06-02.
	await apiJson("PATCH", "/api/v1/me", { timezone: "Asia/Tokyo" }, admin);
	const jstList = (await (
		await apiGet(`/api/v1/agent-entries?workspaceId=${ws.id}`, admin)
	).json()) as Array<{ entryDate: string }>;
	expect(jstList[0]?.entryDate).toBe("2026-06-02");
});

it("does not leak agent entries across workspaces", async () => {
	const { admin, ws } = await setup();
	const agentId = await insertV1Agent(admin);
	await insertV1AgentEntry(agentId, {
		workspaceId: ws.id,
		sessionId: "s1",
		durationMinutes: 10,
	});

	// The member belongs to ws, but a non-member must get 404 for it. Create a
	// second workspace owned by member and confirm ws stays invisible to outsiders.
	const outsider = await signUpUser("Outsider", "outsider@example.com");
	const denied = await apiGet(
		`/api/v1/agent-entries?workspaceId=${ws.id}`,
		outsider,
	);
	expect(denied.status).toBe(404);
});

it("does not show a member another member's agents or activity", async () => {
	const { admin, member, ws } = await setup();
	// Both members work in the same workspace, each with their own agent.
	const a = { agentId: await insertV1Agent(admin) };
	const b = { agentId: await insertV1Agent(member) };
	await insertV1AgentEntry(a.agentId, {
		workspaceId: ws.id,
		sessionId: "sa",
		durationMinutes: 10,
		usage: { totalTokens: 1000 },
	});
	await insertV1AgentEntry(b.agentId, {
		workspaceId: ws.id,
		sessionId: "sb",
		durationMinutes: 5,
		usage: { totalTokens: 500 },
	});

	// The sidebar lists only the caller's own agents.
	const adminAgents = (await (
		await apiGet(`/api/v1/agent-entries/agents?workspaceId=${ws.id}`, admin)
	).json()) as Array<{ id: string }>;
	const memberAgents = (await (
		await apiGet(`/api/v1/agent-entries/agents?workspaceId=${ws.id}`, member)
	).json()) as Array<{ id: string }>;
	expect(adminAgents.map((x) => x.id)).toEqual([a.agentId]);
	expect(memberAgents.map((x) => x.id)).toEqual([b.agentId]);

	// The member's own activity is visible; the other member's is not — even when
	// explicitly querying by the other agent's id.
	const ownList = (await (
		await apiGet(`/api/v1/agent-entries?workspaceId=${ws.id}`, member)
	).json()) as Array<{ agentId: string }>;
	expect(ownList.map((e) => e.agentId)).toEqual([b.agentId]);

	const otherList = (await (
		await apiGet(
			`/api/v1/agent-entries?workspaceId=${ws.id}&agentId=${a.agentId}`,
			member,
		)
	).json()) as unknown[];
	expect(otherList).toHaveLength(0);

	const otherStats = (await (
		await apiGet(
			`/api/v1/agent-entries/stats?workspaceId=${ws.id}&from=2020-01-01&to=2030-12-31&agentId=${a.agentId}`,
			member,
		)
	).json()) as { entryCount: number; totalTokens: number };
	expect(otherStats.entryCount).toBe(0);
	expect(otherStats.totalTokens).toBe(0);

	// The admin is the workspace owner, so they read all agent activity in the
	// workspace (matrix R*): both agents' tokens, not just their own.
	const adminStats = (await (
		await apiGet(
			`/api/v1/agent-entries/stats?workspaceId=${ws.id}&from=2020-01-01&to=2030-12-31`,
			admin,
		)
	).json()) as { totalTokens: number };
	expect(adminStats.totalTokens).toBe(1500);
});

it("lets project members see co-members' agent activity in that project", async () => {
	const { admin, member, ws, project, memberId } = await setup();
	if (!memberId) throw new Error("memberId not resolved");
	// Member joins the project; admin (owner) may log to any project.
	await apiJson(
		"POST",
		`/api/v1/projects/${project.id}/members`,
		{ userId: memberId },
		admin,
	);
	const carol = await signUpUser("Carol", "carol@example.com");
	await apiJson(
		"POST",
		`/api/v1/workspaces/${ws.id}/members`,
		{ email: "carol@example.com" },
		admin,
	);

	const a = { agentId: await insertV1Agent(admin) };
	const b = { agentId: await insertV1Agent(member) };
	// Both agents log into the shared project.
	await insertV1AgentEntry(a.agentId, {
		workspaceId: ws.id,
		sessionId: "pa",
		projectId: project.id,
		durationMinutes: 10,
		usage: { totalTokens: 1000 },
	});
	await insertV1AgentEntry(b.agentId, {
		workspaceId: ws.id,
		sessionId: "pb",
		projectId: project.id,
		durationMinutes: 5,
		usage: { totalTokens: 500 },
	});
	// Admin's agent also logs unassigned (no project) activity.
	await insertV1AgentEntry(a.agentId, {
		workspaceId: ws.id,
		sessionId: "pn",
		durationMinutes: 7,
		usage: { totalTokens: 700 },
	});

	// The member is a project member, so they see both agents' project activity
	// (1000 + 500) but NOT the admin's unassigned, owner-only session (700).
	const memberStats = (await (
		await apiGet(
			`/api/v1/agent-entries/stats?workspaceId=${ws.id}&from=2020-01-01&to=2030-12-31`,
			member,
		)
	).json()) as { totalTokens: number };
	expect(memberStats.totalTokens).toBe(1500);

	// Carol is a workspace member but not a project member: she sees nothing.
	const carolStats = (await (
		await apiGet(
			`/api/v1/agent-entries/stats?workspaceId=${ws.id}&from=2020-01-01&to=2030-12-31`,
			carol,
		)
	).json()) as { totalTokens: number; entryCount: number };
	expect(carolStats.entryCount).toBe(0);
});

// --- bulk delete (owner-only, all-or-nothing) ---

it("keeps V1 sessions readable in an archived workspace", async () => {
	const { admin, ws, project } = await setup();
	const agentId = await insertV1Agent(admin);
	await insertV1AgentEntry(agentId, {
		workspaceId: ws.id,
		sessionId: "s-archived",
		projectId: project.id,
		durationMinutes: 5,
	});
	await apiJson(
		"PATCH",
		`/api/v1/workspaces/${ws.id}`,
		{ archived: true },
		admin,
	);
	const list = (await (
		await apiGet(`/api/v1/agent-entries?workspaceId=${ws.id}`, admin)
	).json()) as unknown[];
	expect(list).toHaveLength(1);
});

it("answers the retired V1 agent endpoints and agent tokens with 410", async () => {
	const { admin, ws } = await setup();
	for (const [method, path] of [
		["POST", "/api/v1/agents"],
		["POST", "/api/v1/agents/a1/token/rotate"],
		["POST", "/api/v1/agent-events"],
		["POST", "/api/v1/agent-events/finalize"],
		["POST", "/api/v1/agent-entries"],
		["POST", "/api/v1/agent-entries/delete"],
	] as const) {
		const res = await apiJson(method, path, {}, admin);
		expect(res.status, `${method} ${path}`).toBe(410);
		expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
			"gone",
		);
	}
	expect((await apiGet("/api/v1/agents", admin)).status).toBe(410);
	// The V1 plugin's agent access token is told why, on any route.
	const res = await appFetch(`/api/v1/agent-entries?workspaceId=${ws.id}`, {
		headers: { authorization: "Bearer spantail_aat_0123456789abcdef" },
	});
	expect(res.status).toBe(410);
	// The V1 sessions stay readable.
	expect(
		(await apiGet(`/api/v1/agent-entries?workspaceId=${ws.id}`, admin)).status,
	).toBe(200);
});
