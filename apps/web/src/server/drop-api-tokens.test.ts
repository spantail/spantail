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

// Migration 0039 drops `api_tokens` (#403): personal API tokens are gone, and
// every token row with them. Nothing references the table, so everything else
// must come through untouched; this test fills a database migrated up to just
// before the drop, then counts every table before and after it.
const DROP_MIGRATION = "0039_drop_api_tokens.sql";

beforeEach(async () => {
	await reset();
	resetTestState();
	await applyD1Migrations(env.DB, migrationsBefore(DROP_MIGRATION));
});

it("drops the API tokens table and keeps every other row", async () => {
	await world();
	const owner = await env.DB.prepare("SELECT id FROM user LIMIT 1").first<{
		id: string;
	}>();
	await env.DB.prepare(
		"INSERT INTO api_tokens (id, user_id, name, token_hash, scopes) VALUES ('t1', ?, 'cli', 'hash', '[\"read\"]')",
	)
		.bind(owner?.id)
		.run();
	const { api_tokens: tokens, ...before } = await tableCounts();
	expect(tokens).toBe(1);
	for (const table of ["user", "work_entries", "agent_sessions", "reports"]) {
		expect(before[table], table).toBeGreaterThan(0);
	}

	await applyD1Migrations(env.DB, migrationsThrough(DROP_MIGRATION));

	expect(await tableCounts()).toEqual(before);
});
