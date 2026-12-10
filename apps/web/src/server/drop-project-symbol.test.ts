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

// Migration 0035 drops `projects.symbol` (#312). Projects and everything that
// references them — work entries, sessions, project members, reports — must
// come through untouched, so this test fills a database migrated up to just
// before the drop, then counts every table before and after it.
const DROP_MIGRATION = "0035_drop_project_symbol.sql";

beforeEach(async () => {
	await reset();
	resetTestState();
	await applyD1Migrations(env.DB, migrationsBefore(DROP_MIGRATION));
});

const projectColumns = async () =>
	(
		await env.DB.prepare("SELECT name FROM pragma_table_info('projects')").all<{
			name: string;
		}>()
	).results.map((row) => row.name);

it("drops the project symbol column and keeps every row", async () => {
	await world();
	const before = await tableCounts();
	for (const table of [
		"projects",
		"project_members",
		"work_entries",
		"agent_sessions",
		"reports",
	]) {
		expect(before[table], table).toBeGreaterThan(0);
	}
	expect(await projectColumns()).toContain("symbol");

	await applyD1Migrations(env.DB, migrationsThrough(DROP_MIGRATION));

	expect(await tableCounts()).toEqual(before);
	expect(await projectColumns()).not.toContain("symbol");
});
