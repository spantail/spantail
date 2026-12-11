import { applyD1Migrations, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";

import { resetTestState } from "../../test/helpers";
import {
	migrationsBefore,
	migrationsThrough,
	tableCounts,
	world,
} from "../../test/migration-world";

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
	await applyD1Migrations(env.DB, migrationsBefore(DROP_MIGRATION));
});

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

	await applyD1Migrations(env.DB, migrationsThrough(DROP_MIGRATION));

	const after = await tableCounts();
	const { agents, agent_entries, agent_events, ...kept } = before;
	expect(after).toEqual(kept);
});
