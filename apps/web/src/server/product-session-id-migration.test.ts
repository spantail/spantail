import { applyD1Migrations, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";

// Migration 0033 renames agent_sessions.external_session_id to
// product_session_id in place: the rows (and their unique key) are kept.
const MIGRATION = "0033_rename_product_session_id.sql";

beforeEach(async () => {
	await reset();
	await applyD1Migrations(
		env.DB,
		env.TEST_MIGRATIONS.filter((m) => m.name < MIGRATION),
	);
});

it("keeps every session's id and its uniqueness under the new name", async () => {
	const now = Date.now();
	await env.DB.prepare(
		"INSERT INTO user (id, name, email, created_at, updated_at) VALUES ('u1', 'Ana', 'ana@example.com', ?, ?)",
	)
		.bind(now, now)
		.run();
	await env.DB.prepare(
		"INSERT INTO agent_sessions (id, user_id, product, external_session_id, started_at, created_at, updated_at) VALUES ('s1', 'u1', 'codex', 'cx-1', ?, ?, ?)",
	)
		.bind(now, now, now)
		.run();

	await applyD1Migrations(
		env.DB,
		env.TEST_MIGRATIONS.filter((m) => m.name >= MIGRATION),
	);

	const row = await env.DB.prepare(
		"SELECT product_session_id FROM agent_sessions WHERE id = 's1'",
	).first<{ product_session_id: string }>();
	expect(row?.product_session_id).toBe("cx-1");
	// The same (user, product, product session id) is still one session.
	await expect(
		env.DB.prepare(
			"INSERT INTO agent_sessions (id, user_id, product, product_session_id, started_at, created_at, updated_at) VALUES ('s2', 'u1', 'codex', 'cx-1', ?, ?, ?)",
		)
			.bind(now, now, now)
			.run(),
	).rejects.toThrow(/UNIQUE/);
});
