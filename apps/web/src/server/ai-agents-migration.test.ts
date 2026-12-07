import { applyD1Migrations, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";

// Migration 0026 registers an agent for every stored session, keyed as
// ingest keys new ones (aiAgentAccountKey), without rebuilding agent_sessions.
const AGENTS_MIGRATION = "0026_add_ai_agents.sql";

beforeEach(async () => {
	await reset();
	await applyD1Migrations(
		env.DB,
		env.TEST_MIGRATIONS.filter((m) => m.name < AGENTS_MIGRATION),
	);
});

const T0 = Date.parse("2026-12-01T10:00:00Z");

async function run(sql: string, ...params: unknown[]) {
	await env.DB.prepare(sql)
		.bind(...params)
		.run();
}

async function session(
	id: string,
	user: string | null,
	agent: string,
	providerAccount: unknown,
) {
	await run(
		`INSERT INTO agent_sessions (id, user_id, agent, external_session_id, provider_account, started_at, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?)`,
		id,
		user,
		agent,
		id,
		providerAccount === null ? null : JSON.stringify(providerAccount),
		T0,
		T0,
	);
}

it("registers one agent per (user, product, account) and keeps every session and its events", async () => {
	await run(
		"INSERT INTO user (id, name, email, created_at, updated_at) VALUES ('u1', 'Ana', 'ana@example.com', ?, ?), ('u2', 'Bo', 'bo@example.com', ?, ?)",
		T0,
		T0,
		T0,
		T0,
	);
	// Carried over from V1: no account facts.
	await session("v1-a", "u1", "claude_code", null);
	await session("v1-b", "u1", "claude_code", null);
	await session("seat-a", "u1", "claude_code", {
		accountUuid: "uuid-1",
		plan: "team",
	});
	await session("seat-b", "u1", "claude_code", {
		accountUuid: "uuid-1",
		plan: "max",
	});
	await session("bedrock", "u1", "claude_code", { provider: "bedrock" });
	await session("plan-only", "u1", "claude_code", { plan: "pro" });
	await session("codex-seat", "u1", "codex", {
		accountId: "ws-1",
		authMode: "Chatgpt",
	});
	await session("codex-key", "u1", "codex", { authMode: "ApiKey" });
	await session("other-user", "u2", "claude_code", null);
	await session("no-user", null, "claude_code", null);
	await run(
		`INSERT INTO agent_session_events (id, agent_session_id, request_id, timestamp, model,
			input_tokens, output_tokens, cache_read_tokens, cache_creation_tokens)
			VALUES ('e1', 'v1-a', 'r1', ?, 'm', 1, 2, 3, 4)`,
		T0,
	);

	await applyD1Migrations(
		env.DB,
		env.TEST_MIGRATIONS.filter((m) => m.name >= AGENTS_MIGRATION),
	);

	const { results: rows } = await env.DB.prepare(
		`SELECT s.id, s.product, a.user_id, a.product AS agent_product, a.account_key
			FROM agent_sessions s LEFT JOIN ai_agents a ON a.id = s.agent_id
			ORDER BY s.id`,
	).all();
	expect(rows).toEqual([
		{
			id: "bedrock",
			product: "claude_code",
			user_id: "u1",
			agent_product: "claude_code",
			account_key: "api_key",
		},
		{
			id: "codex-key",
			product: "codex",
			user_id: "u1",
			agent_product: "codex",
			account_key: "api_key",
		},
		{
			id: "codex-seat",
			product: "codex",
			user_id: "u1",
			agent_product: "codex",
			account_key: "seat:ws-1",
		},
		{
			id: "no-user",
			product: "claude_code",
			user_id: null,
			agent_product: null,
			account_key: null,
		},
		{
			id: "other-user",
			product: "claude_code",
			user_id: "u2",
			agent_product: "claude_code",
			account_key: "default",
		},
		{
			id: "plan-only",
			product: "claude_code",
			user_id: "u1",
			agent_product: "claude_code",
			account_key: "default",
		},
		{
			id: "seat-a",
			product: "claude_code",
			user_id: "u1",
			agent_product: "claude_code",
			account_key: "seat:uuid-1",
		},
		{
			id: "seat-b",
			product: "claude_code",
			user_id: "u1",
			agent_product: "claude_code",
			account_key: "seat:uuid-1",
		},
		{
			id: "v1-a",
			product: "claude_code",
			user_id: "u1",
			agent_product: "claude_code",
			account_key: "default",
		},
		{
			id: "v1-b",
			product: "claude_code",
			user_id: "u1",
			agent_product: "claude_code",
			account_key: "default",
		},
	]);
	const count = async (table: string) =>
		(
			await env.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first<{
				n: number;
			}>()
		)?.n;
	expect(await count("ai_agents")).toBe(6);
	expect(await count("agent_session_events")).toBe(1);
	expect(
		await env.DB.prepare(
			"SELECT name FROM sqlite_master WHERE name = '_session_agent_keys'",
		).first(),
	).toBeNull();
});
