import { env } from "cloudflare:workers";
import { expect } from "vitest";

import {
	apiGet,
	apiJson,
	defaultTemplateId,
	insertAgentSession,
	signUpUser,
} from "./helpers";

// For tests of a migration that drops a table or a column: on D1 a dropped or
// rebuilt table cascades deletes to its children, so they fill a database
// through the API and compare every table's row count before and after.

/**
 * The migrations to fill a database with before `dropMigration`: every earlier
 * one, plus those the app's writes need whatever the drop: the OAuth server's
 * tables, which the app reads on every sign-in and which no other table
 * references, and the columns every report version and agent session is
 * written with.
 */
const APP_REQUIRED_MIGRATIONS = [
	"0037_add_oauth_server.sql",
	"0038_add_oauth_device_code.sql",
	"0041_report_content_filters.sql",
	"0043_codex_reread_through.sql",
	"0044_codex_subagents.sql",
];

export function migrationsBefore(dropMigration: string) {
	return env.TEST_MIGRATIONS.filter(
		(m) => m.name < dropMigration || APP_REQUIRED_MIGRATIONS.includes(m.name),
	);
}

/**
 * The same, plus `dropMigration` itself, so a later migration that drops
 * another table does not change the before/after comparison.
 */
export function migrationsThrough(dropMigration: string) {
	return env.TEST_MIGRATIONS.filter(
		(m) => m.name <= dropMigration || APP_REQUIRED_MIGRATIONS.includes(m.name),
	);
}

/** Every table's row count, by name. */
export async function tableCounts(): Promise<Record<string, number>> {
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
export async function world() {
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
