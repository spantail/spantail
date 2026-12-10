import { applyD1Migrations, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";

import {
	apiGet,
	apiJson,
	defaultTemplateId,
	insertAgentSession,
	resetTestState,
	signUpUser,
} from "../../test/helpers";

// Migration 0034 drops V1's agent tables (#346). Work entries, reports, and
// everything hanging off them must come through untouched: on D1 a dropped
// or rebuilt table cascades deletes to its children, so this test fills a
// database migrated up to just before the drop, through the API, then counts
// every table before and after it.
const DROP_MIGRATION = "0034_drop_v1_agent_tables.sql";
const V1_TABLES = ["agents", "agent_entries", "agent_events"];

beforeEach(async () => {
	await reset();
	resetTestState();
	await applyD1Migrations(
		env.DB,
		env.TEST_MIGRATIONS.filter((m) => m.name < DROP_MIGRATION),
	);
});

async function tableCounts(): Promise<Record<string, number>> {
	const tables = await env.DB.prepare(
		"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations' ORDER BY name",
	).all<{ name: string }>();
	const counts: Record<string, number> = {};
	for (const { name } of tables.results) {
		const row = await env.DB.prepare(
			`SELECT count(*) AS n FROM "${name}"`,
		).first<{ n: number }>();
		counts[name] = row?.n ?? 0;
	}
	return counts;
}

/** A workspace with work, sessions linked to it, and a shared, discussed report. */
async function world() {
	const owner = await signUpUser("Owner", "owner@example.com");
	const member = await signUpUser("Member", "member@example.com");
	const ws = (await (
		await apiJson(
			"POST",
			"/api/v2/workspaces",
			{ slug: "acme", name: "Acme" },
			owner,
		)
	).json()) as { id: string };
	await apiJson(
		"POST",
		`/api/v2/workspaces/${ws.id}/members`,
		{ email: "member@example.com" },
		owner,
	);
	const memberId = (
		(await (await apiGet("/api/v2/me", member)).json()) as {
			user: { id: string };
		}
	).user.id;
	// The member reads the project, so the report can be sent to them.
	const project = (await (
		await apiJson(
			"POST",
			`/api/v2/workspaces/${ws.id}/projects`,
			{ slug: "app", name: "App", memberUserIds: [memberId] },
			owner,
		)
	).json()) as { id: string };
	const sessions = [
		await insertAgentSession(owner, {
			workspaceId: ws.id,
			sessionId: "s1",
			projectId: project.id,
		}),
		await insertAgentSession(owner, { workspaceId: ws.id, sessionId: "s2" }),
	];
	for (const [day, agentSessionIds] of [
		["2026-06-01", sessions],
		["2026-06-02", []],
	] as const) {
		const res = await apiJson(
			"POST",
			"/api/v2/work-entries",
			{
				workspaceId: ws.id,
				projectId: project.id,
				entryDate: day,
				durationMinutes: 30,
				description: "Work",
				agentSessionIds,
			},
			owner,
		);
		expect(res.status).toBe(201);
	}
	const report = (await (
		await apiJson(
			"POST",
			"/api/v2/reports",
			{
				name: "Daily",
				templateId: await defaultTemplateId(owner),
				filters: { workspaceIds: [ws.id], dateRange: "today" },
			},
			owner,
		)
	).json()) as { id: string; reportContentId: string };
	const sent = await apiJson(
		"POST",
		`/api/v2/reports/${report.id}/sends`,
		{ recipientUserIds: [memberId] },
		owner,
	);
	expect(sent.status, await sent.clone().text()).toBeLessThan(300);
	await apiJson("POST", `/api/v2/reports/${report.id}/share-links`, {}, owner);
	await apiJson(
		"POST",
		`/api/v2/report-contents/${report.reportContentId}/comments`,
		{ body: "Looks good" },
		member,
	);
	await apiJson(
		"PUT",
		`/api/v2/report-contents/${report.reportContentId}/reactions/heart`,
		undefined,
		owner,
	);
	const ownerId = (
		(await (await apiGet("/api/v2/me", owner)).json()) as {
			user: { id: string };
		}
	).user.id;
	return { ws, project, ownerId };
}

/** V1's frozen rows: a registered agent, one session, and one model call. */
async function v1Rows(ownerId: string, workspaceId: string, projectId: string) {
	const t = Date.parse("2026-06-01T10:00:00Z");
	await env.DB.prepare(
		"INSERT INTO agents (id, user_id, type, name, created_at) VALUES ('a1', ?, 'claude_code', 'Laptop', ?)",
	)
		.bind(ownerId, t)
		.run();
	await env.DB.prepare(
		`INSERT INTO agent_entries (id, workspace_id, owner_user_id, project_id, agent_id,
			session_id, duration_minutes, active_duration_minutes, started_at, ended_at,
			created_at, updated_at)
		 VALUES ('e1', ?, ?, ?, 'a1', 'v1-session', 10, 3, ?, ?, ?, ?)`,
	)
		.bind(workspaceId, ownerId, projectId, t, t + 600_000, t, t)
		.run();
	await env.DB.prepare(
		`INSERT INTO agent_events (id, agent_id, workspace_id, session_id, source_id,
			timestamp, usage, created_at)
		 VALUES ('ev1', 'a1', ?, 'v1-session', 'msg_1', ?, '{}', ?)`,
	)
		.bind(workspaceId, t, t)
		.run();
}

it("drops the V1 agent tables and keeps every other row", async () => {
	const { ws, project, ownerId } = await world();
	await v1Rows(ownerId, ws.id, project.id);
	const before = await tableCounts();
	// The world really has the rows the drop must spare.
	for (const table of [
		"work_entries",
		"work_entry_agent_entries",
		"agent_sessions",
		"reports",
		"report_content",
		"report_deliveries",
		"report_shares",
		"report_comments",
		"report_reactions",
	]) {
		expect(before[table], table).toBeGreaterThan(0);
	}
	for (const table of V1_TABLES) expect(before[table], table).toBe(1);

	await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

	const after = await tableCounts();
	const { agents, agent_entries, agent_events, ...kept } = before;
	expect(after).toEqual(kept);
});
