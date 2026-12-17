import { applyD1Migrations, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { normalizeRepositoryUrl } from "#core";
import { createDb, deleteOwnAgentSessions } from "#db";

// Migrations 0020-0023 carry V1 agent sessions and their model calls over to
// agent_sessions and agent_session_events (docs/data-model.md, Migration from
// V1), and 0025 repoints work-entry links to agent_sessions. Each test starts
// from a database migrated up to just before the V1 carry-over, writes V1
// rows, then applies the rest up to 0034, which drops the V1 tables
// (drop-v1-agent-tables.test.ts).
const FIRST_V2_MIGRATION = "0020_migrate_v1_agent_sessions.sql";
const DROP_V1_MIGRATION = "0034_drop_v1_agent_tables.sql";
const LINKS_TO_V2_MIGRATION = "0025_link_work_entries_to_agent_sessions.sql";

beforeEach(async () => {
	await reset();
	await applyD1Migrations(
		env.DB,
		env.TEST_MIGRATIONS.filter((m) => m.name < FIRST_V2_MIGRATION),
	);
});

const T0 = Date.parse("2026-06-01T10:00:00Z");

async function run(sql: string, ...params: unknown[]) {
	await env.DB.prepare(sql)
		.bind(...params)
		.run();
}

async function v1World() {
	await run(
		"INSERT INTO user (id, name, email, created_at, updated_at) VALUES ('u1', 'Ana', 'ana@example.com', ?, ?), ('u2', 'Bo', 'bo@example.com', ?, ?)",
		T0,
		T0,
		T0,
		T0,
	);
	await run(
		"INSERT INTO workspaces (id, slug, name) VALUES ('w1', 'acme', 'Acme')",
	);
	await run(
		"INSERT INTO projects (id, workspace_id, slug, name) VALUES ('p1', 'w1', 'app', 'App')",
	);
	await run(
		"INSERT INTO agents (id, user_id, type, name, created_at) VALUES ('a1', 'u1', 'claude_code', 'Laptop', ?), ('a2', 'u1', 'claude_code', 'Desktop', ?), ('a3', 'u2', 'claude_code', 'CC', ?)",
		T0,
		T0,
		T0,
	);
	await run(
		"INSERT INTO agent_tokens (id, agent_id, name, token_hash, created_at) VALUES ('t1', 'a1', 'Default', 'hash', ?)",
		T0,
	);
}

async function entry(row: {
	id: string;
	agent?: string;
	user?: string;
	session: string;
	project?: string | null;
	start?: number;
	end?: number | null;
	duration?: number;
	usage?: unknown;
	context?: unknown;
	description?: string | null;
}) {
	await run(
		`INSERT INTO agent_entries (id, workspace_id, owner_user_id, project_id, agent_id,
			session_id, duration_minutes, active_duration_minutes, usage, context,
			description, started_at, ended_at, created_at, updated_at)
		 VALUES (?, 'w1', ?, ?, ?, ?, ?, 3, ?, ?, ?, ?, ?, ?, ?)`,
		row.id,
		row.user ?? "u1",
		row.project === undefined ? "p1" : row.project,
		row.agent ?? "a1",
		row.session,
		row.duration ?? 10,
		row.usage == null ? null : JSON.stringify(row.usage),
		row.context == null ? null : JSON.stringify(row.context),
		row.description ?? null,
		row.start ?? T0,
		row.end === undefined ? T0 + 600_000 : row.end,
		T0,
		T0,
	);
}

async function event(
	id: string,
	session: string,
	model: string | null,
	usage: Record<string, number>,
	opts: {
		agent?: string;
		at?: number;
		attributes?: Record<string, unknown>;
	} = {},
) {
	await run(
		`INSERT INTO agent_events (id, agent_id, workspace_id, session_id, source_id,
			timestamp, model, usage, cost_usd, attributes, created_at)
		 VALUES (?, ?, 'w1', ?, ?, ?, ?, ?, 0.5, ?, ?)`,
		id,
		opts.agent ?? "a1",
		session,
		`msg_${id}`,
		opts.at ?? T0,
		model,
		JSON.stringify(usage),
		JSON.stringify(
			opts.attributes ?? { "request.id": `req_${id}`, "app.version": "2.1.0" },
		),
		T0,
	);
}

async function migrate() {
	await applyD1Migrations(
		env.DB,
		env.TEST_MIGRATIONS.filter((m) => m.name < DROP_V1_MIGRATION),
	);
}

async function session(id: string): Promise<Record<string, unknown>> {
	const row = await env.DB.prepare("SELECT * FROM agent_sessions WHERE id = ?")
		.bind(id)
		.first<Record<string, unknown>>();
	if (!row) throw new Error(`no session ${id}`);
	return {
		...row,
		usage: row.usage === null ? null : JSON.parse(row.usage as string),
		branches: row.branches === null ? null : JSON.parse(row.branches as string),
		refs: row.refs === null ? null : JSON.parse(row.refs as string),
	};
}

it("carries a V1 session over with its quantities, times, place and references", async () => {
	await v1World();
	await entry({
		id: "e1",
		session: "s1",
		usage: { totalTokens: 999, model: "claude-opus-4-8", costUsd: 1.5 },
		context: {
			models: ["claude-opus-4-8", "claude-haiku-4-5"],
			branches: ["feat/x", "main"],
			repositories: ["https://github.com/acme/app"],
			refs: ["github:acme/app#12"],
		},
		description: "Refactor the importer",
	});
	await event("1", "s1", "claude-opus-4-8", {
		input_tokens: 10,
		output_tokens: 20,
		cache_read_input_tokens: 300,
		cache_creation_input_tokens: 40,
	});
	await event("2", "s1", "claude-opus-4-8", {
		input_tokens: 1,
		output_tokens: 2,
		cache_read_input_tokens: 3,
		cache_creation_input_tokens: 4,
	});
	await event("3", "s1", "claude-haiku-4-5", {
		input_tokens: 5,
		output_tokens: 6,
	});
	await event("4", "s1", null, { input_tokens: 7, output_tokens: 8 });
	await migrate();

	expect(await session("e1")).toMatchObject({
		user_id: "u1",
		ingest_token_id: null,
		product: "claude_code",
		product_session_id: "s1",
		workspace_id: "w1",
		project_id: "p1",
		destination_source: "explicit",
		claimed_bot_name: null,
		repository_url: "https://github.com/acme/app",
		// The V1 description is not a one-line title; it is dropped.
		title: null,
		branches: ["feat/x", "main"],
		refs: ["github:acme/app#12"],
		provider_account: null,
		// V1 active time includes human time: not agent time.
		agent_time_ms: null,
		started_at: T0,
		ended_at: T0 + 600_000,
		usage: [
			{
				model: "claude-haiku-4-5",
				inputTokens: 5,
				outputTokens: 6,
				cacheReadTokens: 0,
				cacheCreationTokens: 0,
			},
			{
				model: "claude-opus-4-8",
				inputTokens: 11,
				outputTokens: 22,
				cacheReadTokens: 303,
				cacheCreationTokens: 44,
			},
			{
				model: "unknown",
				inputTokens: 7,
				outputTokens: 8,
				cacheReadTokens: 0,
				cacheCreationTokens: 0,
			},
		],
	});
});

it("copies the model calls, keyed by request id like V2 ingest", async () => {
	await v1World();
	await entry({ id: "e1", session: "s1" });
	await event("1", "s1", "claude-opus-4-8", {
		input_tokens: 10,
		output_tokens: 20,
		cache_read_input_tokens: 300,
		cache_creation_input_tokens: 40,
	});
	// No request id: keyed by the V1 message id.
	await event(
		"2",
		"s1",
		null,
		{ input_tokens: 1 },
		{ attributes: { "vcs.ref.head.name": "main" } },
	);
	// A later call reusing request id req_1 keeps its own key.
	await event(
		"3",
		"s1",
		"claude-opus-4-8",
		{ output_tokens: 5 },
		{ at: T0 + 1000, attributes: { "request.id": "req_1" } },
	);
	// A call of a session with no V1 row is not carried over.
	await event("4", "orphan", "claude-opus-4-8", { input_tokens: 9 });
	await migrate();

	const { results } = await env.DB.prepare(
		"SELECT * FROM agent_session_events ORDER BY id",
	).all<Record<string, unknown>>();
	expect(results).toEqual([
		expect.objectContaining({
			id: "1",
			agent_session_id: "e1",
			workspace_id: "w1",
			ingest_token_id: null,
			request_id: "req_1",
			timestamp: T0,
			model: "claude-opus-4-8",
			input_tokens: 10,
			output_tokens: 20,
			cache_read_tokens: 300,
			cache_creation_tokens: 40,
			// Only the allowlisted attribute is kept.
			attributes: JSON.stringify({ "app.version": "2.1.0" }),
		}),
		expect.objectContaining({
			id: "2",
			request_id: "v1:msg_2",
			model: "unknown",
			input_tokens: 1,
			output_tokens: 0,
			attributes: null,
		}),
		expect.objectContaining({
			id: "3",
			request_id: "v1:msg_3",
			output_tokens: 5,
		}),
	]);
	// The session's usage is the sum of its copied calls.
	expect((await session("e1")).usage).toEqual([
		{
			model: "claude-opus-4-8",
			inputTokens: 10,
			outputTokens: 25,
			cacheReadTokens: 300,
			cacheCreationTokens: 40,
		},
		{
			model: "unknown",
			inputTokens: 1,
			outputTokens: 0,
			cacheReadTokens: 0,
			cacheCreationTokens: 0,
		},
	]);
});

it("takes a summary-path session's tokens and end from its V1 totals", async () => {
	await v1World();
	await entry({
		id: "e1",
		session: "s1",
		project: null,
		end: null,
		duration: 25,
		usage: {
			inputTokens: 100,
			outputTokens: 200,
			cacheReadTokens: 300,
			totalTokens: 600,
		},
		context: { models: ["claude-sonnet-4-6"] },
	});
	await entry({ id: "e2", session: "s2", usage: null, context: null });
	// A total without per-kind counts has no V2 shape: unknown, not zero.
	await entry({ id: "e3", session: "s3", usage: { totalTokens: 1000 } });
	await migrate();

	expect(await session("e1")).toMatchObject({
		project_id: null,
		ended_at: T0 + 25 * 60_000,
		branches: null,
		refs: null,
		repository_url: null,
		usage: [
			{
				model: "claude-sonnet-4-6",
				inputTokens: 100,
				outputTokens: 200,
				cacheReadTokens: 300,
				cacheCreationTokens: 0,
			},
		],
	});
	expect((await session("e2")).usage).toBeNull();
	expect((await session("e3")).usage).toBeNull();
});

it("keeps every session when one user sent the same session id through two agents", async () => {
	await v1World();
	await entry({ id: "e1", agent: "a1", session: "dup", start: T0 });
	await entry({ id: "e2", agent: "a2", session: "dup", start: T0 + 1000 });
	// Another user's session with the same id is a different session.
	await entry({ id: "e3", agent: "a3", user: "u2", session: "dup" });
	await migrate();

	expect((await session("e1")).product_session_id).toBe("dup");
	expect((await session("e2")).product_session_id).toBe("dup~v1:e2");
	expect((await session("e3")).product_session_id).toBe("dup");
});

it("normalizes the first repository like a newly reported one", async () => {
	await v1World();
	const inputs = [
		"https://github.com/acme/app",
		"https://GitHub.com/acme/app/",
		"https://github.com/acme/app.git",
		"https://github.com/acme/app.git/",
		"https://github.com/acme/app?ref=main#readme",
		"https://github.com/acme/app/#frag",
		"https://user:secret@github.com/acme/app",
		"git@github.com:acme/app.git",
		"ssh://git@gitlab.example.com/team/app.git",
		"ssh://gitlab.example.com/team/app",
		"http://Example.COM:8080/a/b",
		" https://github.com/acme/spaced ",
		"https://github.com/acme/app/tree/main",
		"https://github.com/",
		"https://github.com",
		"/home/me/app",
		"file:///tmp/x",
	];
	for (const [i, url] of inputs.entries()) {
		await entry({
			id: `e${i}`,
			session: `s${i}`,
			context: { repositories: [url, "https://github.com/acme/other"] },
		});
	}
	await migrate();

	for (const [i, url] of inputs.entries()) {
		expect((await session(`e${i}`)).repository_url, url).toBe(
			normalizeRepositoryUrl(url),
		);
	}
});

it("keeps the V1 rows, work-entry links, and retires agent tokens and the switch", async () => {
	await v1World();
	await entry({ id: "e1", session: "s1" });
	await run(
		"INSERT INTO work_entries (id, workspace_id, user_id, entry_date, duration_minutes, description) VALUES ('we1', 'w1', 'u1', '2026-06-01', 30, 'Work')",
	);
	await run(
		"INSERT INTO work_entry_agent_entries (work_entry_id, agent_entry_id, created_at) VALUES ('we1', 'e1', ?)",
		T0,
	);
	await migrate();

	const count = async (sql: string) =>
		(await env.DB.prepare(sql).first<{ n: number }>())?.n;
	expect(await count("SELECT count(*) AS n FROM agent_entries")).toBe(1);
	expect(await count("SELECT count(*) AS n FROM agents")).toBe(3);
	expect(
		await count(
			"SELECT count(*) AS n FROM work_entry_agent_entries l JOIN agent_sessions s ON s.id = l.agent_session_id",
		),
	).toBe(1);
	expect(
		await count(
			"SELECT count(*) AS n FROM sqlite_master WHERE name = 'agent_tokens'",
		),
	).toBe(0);
	expect(
		await count(
			"SELECT count(*) AS n FROM pragma_table_info('instance_settings') WHERE name = 'agents_enabled'",
		),
	).toBe(0);
});

it("deletes a carried-over session as the user's own", async () => {
	await v1World();
	await entry({ id: "e1", session: "s1" });
	await entry({ id: "e2", session: "s2" });
	await event("1", "s1", "claude-opus-4-8", { input_tokens: 1 });
	await event("2", "s2", "claude-opus-4-8", { input_tokens: 1 });
	await migrate();
	// The column the app's deletion reads.
	await applyD1Migrations(
		env.DB,
		env.TEST_MIGRATIONS.filter((m) => m.name === "0044_codex_subagents.sql"),
	);

	const db = createDb(env.DB);
	// Another user's id is not theirs to delete.
	expect(await deleteOwnAgentSessions(db, "u2", ["e1"])).toBe(0);
	expect(await deleteOwnAgentSessions(db, "u1", ["e1"])).toBe(1);

	const ids = async (sql: string) =>
		(await env.DB.prepare(sql).all<{ id: string }>()).results.map((r) => r.id);
	expect(await ids("SELECT id FROM agent_sessions")).toEqual(["e2"]);
});

it("repoints work-entry links to agent_sessions and keeps every work entry", async () => {
	await v1World();
	await entry({ id: "e1", session: "s1" });
	await entry({ id: "e2", session: "s2" });
	await run(
		"INSERT INTO work_entries (id, workspace_id, user_id, entry_date, duration_minutes, description) VALUES ('we1', 'w1', 'u1', '2026-06-01', 30, 'Work'), ('we2', 'w1', 'u1', '2026-06-01', 15, 'More')",
	);
	await run(
		"INSERT INTO work_entry_agent_entries (work_entry_id, agent_entry_id, created_at) VALUES ('we1', 'e1', ?), ('we1', 'e2', ?), ('we2', 'e2', ?)",
		T0,
		T0,
		T0,
	);
	// Carry the V1 sessions over, then lose one V2 session before the links
	// move: a link to it has nothing to point at and is not copied.
	await applyD1Migrations(
		env.DB,
		env.TEST_MIGRATIONS.filter((m) => m.name < LINKS_TO_V2_MIGRATION),
	);
	await run("DELETE FROM agent_sessions WHERE id = 'e2'");
	await migrate();

	const links = (
		await env.DB.prepare(
			"SELECT work_entry_id, agent_session_id FROM work_entry_agent_entries ORDER BY work_entry_id",
		).all<{ work_entry_id: string; agent_session_id: string }>()
	).results;
	expect(links).toEqual([{ work_entry_id: "we1", agent_session_id: "e1" }]);
	const workEntries = (
		await env.DB.prepare("SELECT id FROM work_entries ORDER BY id").all<{
			id: string;
		}>()
	).results.map((r) => r.id);
	expect(workEntries).toEqual(["we1", "we2"]);

	// The link now follows the V2 session: deleting it drops the link and
	// leaves the work entry.
	await run("DELETE FROM agent_sessions WHERE id = 'e1'");
	expect(
		(
			await env.DB.prepare(
				"SELECT count(*) AS n FROM work_entry_agent_entries",
			).first<{ n: number }>()
		)?.n,
	).toBe(0);
	expect(
		(
			await env.DB.prepare("SELECT count(*) AS n FROM work_entries").first<{
				n: number;
			}>()
		)?.n,
	).toBe(2);
});
