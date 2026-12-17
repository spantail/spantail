import { applyD1Migrations, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";

// Migration 0043 adds agent_sessions.reread_through and fills it for the Codex
// sessions there are: the time of the latest call that is not provisional.
const MIGRATION = "0043_codex_reread_through.sql";

beforeEach(async () => {
	await reset();
	await applyD1Migrations(
		env.DB,
		env.TEST_MIGRATIONS.filter((m) => m.name < MIGRATION),
	);
});

it("fills the latest re-read call of Codex sessions only", async () => {
	const statements = [
		"INSERT INTO user (id, name, email, created_at, updated_at) VALUES ('u1', 'Ada', 'ada@example.com', 0, 0)",
		`INSERT INTO agent_sessions (id, user_id, product, product_session_id, started_at) VALUES
			('reread', 'u1', 'codex', 'c1', 0), ('otel', 'u1', 'codex', 'c2', 0),
			('empty', 'u1', 'codex', 'c3', 0), ('claude', 'u1', 'claude_code', 's1', 0)`,
		...[
			["reread", "resp_2", 200],
			["reread", "resp_1", 100],
			["reread", "otel:later", 300],
			["otel", "otel:only", 100],
			["claude", "req_1", 100],
		].map(
			([session, request, timestamp]) =>
				`INSERT INTO agent_session_events (id, agent_session_id, request_id, timestamp, model, input_tokens, output_tokens, cache_read_tokens, cache_creation_tokens) VALUES ('${session}${request}', '${session}', '${request}', ${timestamp}, 'm', 1, 1, 0, 0)`,
		),
	];
	await env.DB.batch(statements.map((s) => env.DB.prepare(s)));

	await applyD1Migrations(
		env.DB,
		env.TEST_MIGRATIONS.filter((m) => m.name === MIGRATION),
	);

	const { results } = await env.DB.prepare(
		"SELECT id, reread_through FROM agent_sessions ORDER BY id",
	).all();
	expect(results).toEqual([
		{ id: "claude", reread_through: null },
		{ id: "empty", reread_through: null },
		{ id: "otel", reread_through: null },
		{ id: "reread", reread_through: 200 },
	]);
	const events = await env.DB.prepare(
		"SELECT count(*) AS n FROM agent_session_events",
	).first();
	expect(events).toEqual({ n: 5 });
});
