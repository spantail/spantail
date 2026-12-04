import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { repoRoot } from "./exec";

/**
 * Fills the LOCAL D1 with V1 agent activity (registered agents, agent tokens,
 * agent_entries, agent_events, work-entry links) at a realistic volume, on top
 * of an already seeded dataset, to rehearse the V1 → V2 agent-session migration
 * (docs/data-model.md, Migration from V1). Local only: it writes the Miniflare
 * SQLite file directly, so stop `pnpm dev` first.
 *
 *   pnpm db:seed:v1-agents [sessions] [seed] [maxTurns] [longest]
 *
 * Defaults: 20000 sessions, seed 1, up to 70 model calls in an ordinary
 * session, and no extra-long session (`longest` adds one with that many).
 *
 * Besides ordinary hook-fed sessions it deliberately produces the edge cases
 * the migration must handle: summary-path sessions (no events), sessions with
 * no / several / oddly formatted repositories, a null event model, events
 * without a request id or sharing one, the same session id under two of one
 * user's agents, orphan events, and sessions whose project was deleted.
 */

const SESSIONS = Number(process.argv[2] ?? 20_000);
const SEED = Number(process.argv[3] ?? 1);
const MAX_TURNS = Number(process.argv[4] ?? 70);
const LONGEST = Number(process.argv[5] ?? 0);
const DAY_MS = 86_400_000;
const MODELS = ["claude-opus-4-8", "claude-sonnet-4-6", "claude-haiku-4-5"];

function localD1Path(): string {
	const dir = join(
		repoRoot,
		"apps/web/.wrangler/state/v3/d1/miniflare-D1DatabaseObject",
	);
	const file = readdirSync(dir).find(
		(f) => f.endsWith(".sqlite") && f !== "metadata.sqlite",
	);
	if (!file) throw new Error(`No local D1 database under ${dir}`);
	return join(dir, file);
}

/** mulberry32: a small deterministic PRNG, so a run is reproducible. */
function rng(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const random = rng(SEED);
const int = (min: number, max: number) =>
	min + Math.floor(random() * (max - min + 1));
const chance = (p: number) => random() < p;
function pick<T>(items: readonly T[]): T {
	return items[Math.floor(random() * items.length)] as T;
}

/** Repository forms a V1 client could have reported (mostly normalized). */
function repositories(owner: string, repo: string): string[] | undefined {
	const roll = random();
	if (roll < 0.15) return undefined;
	const base = `https://github.com/${owner}/${repo}`;
	if (roll < 0.8) return [base];
	if (roll < 0.86) return [`https://GitHub.com/${owner}/${repo}/`];
	if (roll < 0.9) return [`${base}?ref=main#readme`];
	if (roll < 0.93) return [`https://gitlab.example.com/${owner}/${repo}`];
	if (roll < 0.95) return ["/home/dev/scratch"];
	return [base, `https://github.com/${owner}/${repo}-docs`];
}

function main(): void {
	const db = new DatabaseSync(localD1Path());
	db.exec("PRAGMA foreign_keys = ON");

	const memberships = db
		.prepare(
			`SELECT m.user_id AS userId, m.workspace_id AS workspaceId
			 FROM workspace_members m JOIN workspaces w ON w.id = m.workspace_id
			 WHERE w.archived_at IS NULL`,
		)
		.all() as { userId: string; workspaceId: string }[];
	if (memberships.length === 0) {
		throw new Error("Seed a dataset first (pnpm db:seed demo).");
	}
	const projectsByWs = new Map<string, string[]>();
	for (const p of db
		.prepare("SELECT id, workspace_id AS ws FROM projects")
		.all() as { id: string; ws: string }[]) {
		projectsByWs.set(p.ws, [...(projectsByWs.get(p.ws) ?? []), p.id]);
	}
	const workEntries = db
		.prepare(
			"SELECT id, user_id AS userId, workspace_id AS ws FROM work_entries",
		)
		.all() as { id: string; userId: string; ws: string }[];
	const entriesByUserWs = new Map<string, string[]>();
	for (const e of workEntries) {
		const key = `${e.userId}:${e.ws}`;
		entriesByUserWs.set(key, [...(entriesByUserWs.get(key) ?? []), e.id]);
	}

	const users = [...new Set(memberships.map((m) => m.userId))];
	const wsByUser = new Map<string, string[]>();
	for (const m of memberships) {
		wsByUser.set(m.userId, [...(wsByUser.get(m.userId) ?? []), m.workspaceId]);
	}

	const insertAgent = db.prepare(
		`INSERT INTO agents (id, user_id, type, name, created_at, disabled_at, archived_at)
		 VALUES (?, ?, 'claude_code', ?, ?, ?, ?)`,
	);
	const insertToken = db.prepare(
		`INSERT INTO agent_tokens (id, agent_id, name, token_hash, last_used_at, expires_at, created_at)
		 VALUES (?, ?, 'Default', ?, ?, NULL, ?)`,
	);
	const insertEntry = db.prepare(
		`INSERT INTO agent_entries (id, workspace_id, owner_user_id, project_id, agent_id,
		   session_id, duration_minutes, active_duration_minutes, usage, context,
		   rollup_event_count, description, started_at, ended_at, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
	);
	const insertEvent = db.prepare(
		`INSERT INTO agent_events (id, agent_id, workspace_id, session_id, source_id,
		   timestamp, operation, model, usage, cost_usd, attributes, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, 'chat', ?, ?, ?, ?, ?)`,
	);
	const insertLink = db.prepare(
		`INSERT OR IGNORE INTO work_entry_agent_entries (work_entry_id, agent_entry_id, created_at)
		 VALUES (?, ?, ?)`,
	);

	const now = Date.now();
	// One to three agents per user (re-registering the plugin made a new one).
	const agentsByUser = new Map<string, string[]>();
	let agentCount = 0;
	let eventCount = 0;
	let linkCount = 0;
	const sessionIdsByUser = new Map<
		string,
		{ sessionId: string; agentId: string }[]
	>();

	db.exec("BEGIN");
	for (const user of users) {
		const ids: string[] = [];
		for (let i = 0, n = int(1, 3); i < n; i++) {
			const id = randomUUID();
			const createdAt = now - int(200, 400) * DAY_MS;
			insertAgent.run(
				id,
				user,
				`Claude Code ${i + 1}`,
				createdAt,
				chance(0.1) ? now - int(1, 30) * DAY_MS : null,
				null,
			);
			insertToken.run(
				randomUUID(),
				id,
				randomUUID().replaceAll("-", ""),
				chance(0.7) ? now - int(0, 30) * DAY_MS : null,
				createdAt,
			);
			ids.push(id);
			agentCount++;
		}
		agentsByUser.set(user, ids);
	}

	for (let s = 0; s < SESSIONS; s++) {
		const user = pick(users);
		const userAgents = agentsByUser.get(user) as string[];
		let agentId = pick(userAgents);
		const ws = pick(wsByUser.get(user) as string[]);
		const projects = projectsByWs.get(ws) ?? [];
		const projectId = projects.length && chance(0.8) ? pick(projects) : null;
		// ~0.5%: a session id already sent by another of this user's agents.
		const previous = sessionIdsByUser.get(user) ?? [];
		const reused =
			previous.length > 0 && userAgents.length > 1 && chance(0.005)
				? pick(previous)
				: null;
		if (reused) {
			agentId = userAgents.find((a) => a !== reused.agentId) as string;
		}
		const sessionId = reused?.sessionId ?? randomUUID();
		if (!reused) {
			sessionIdsByUser.set(user, [...previous, { sessionId, agentId }]);
		}
		const repo = `repo-${int(1, 12)}`;
		const startMs = now - int(1, 365) * DAY_MS - int(0, DAY_MS);
		const branches = chance(0.85)
			? [`feature/${repo}-${int(1, 200)}`, ...(chance(0.2) ? ["main"] : [])]
			: undefined;
		const refs = chance(0.4)
			? [`github:acme/${repo}#${int(1, 900)}`]
			: undefined;
		const description = chance(0.6)
			? chance(0.2)
				? "Refactor the importer\n\n- split parsing\n- add tests"
				: `Work on ${repo}`
			: null;

		const summaryPath = !(s === 0 && LONGEST > 0) && chance(0.05);
		let usage: Record<string, number | string> | null;
		let models: string[];
		let endMs: number | null;
		let active: number | null = null;
		let rollupEvents: number | null = null;
		if (summaryPath) {
			const model = pick(MODELS);
			models = [model];
			endMs = chance(0.3) ? null : startMs + int(5, 120) * 60_000;
			usage = chance(0.2)
				? null
				: {
						inputTokens: int(1_000, 90_000),
						outputTokens: int(1_000, 50_000),
						cacheCreationTokens: int(0, 20_000),
						cacheReadTokens: int(0, 900_000),
						model,
						...(chance(0.5) ? { costUsd: 1.25 } : {}),
					};
			if (usage) {
				usage.totalTokens =
					(usage.inputTokens as number) +
					(usage.outputTokens as number) +
					(usage.cacheCreationTokens as number) +
					(usage.cacheReadTokens as number);
			}
		} else {
			// Long tail: most sessions are short, a few run for hundreds of turns.
			const turns =
				s === 0 && LONGEST > 0
					? LONGEST
					: chance(0.05)
						? int(150, 400)
						: int(5, MAX_TURNS);
			const sessionModels = chance(0.25) ? [MODELS[0], MODELS[2]] : [MODELS[0]];
			let t = startMs;
			const totals = { in: 0, out: 0, cc: 0, cr: 0 };
			const used = new Set<string>();
			const sharedRequest = chance(0.01) ? `req_${randomUUID()}` : null;
			for (let i = 0; i < turns; i++) {
				t += int(5, 240) * 1000 + (chance(0.03) ? int(16, 90) * 60_000 : 0);
				const model = chance(0.002) ? null : pick(sessionModels as string[]);
				if (model) used.add(model);
				const u = {
					input_tokens: int(1, 3_000),
					output_tokens: int(20, 4_000),
					cache_creation_input_tokens: int(0, 8_000),
					cache_read_input_tokens: int(1_000, 180_000),
				};
				totals.in += u.input_tokens;
				totals.out += u.output_tokens;
				totals.cc += u.cache_creation_input_tokens;
				totals.cr += u.cache_read_input_tokens;
				const requestId =
					sharedRequest && i < 2
						? sharedRequest
						: chance(0.02)
							? null
							: `req_${randomUUID()}`;
				insertEvent.run(
					randomUUID(),
					agentId,
					ws,
					sessionId,
					`msg_${randomUUID()}`,
					t,
					model,
					JSON.stringify({ ...u, service_tier: "standard" }),
					chance(0.3) ? 0.01 : null,
					JSON.stringify({
						"vcs.ref.head.name": branches?.[0] ?? "main",
						"app.version": "2.1.201",
						...(requestId ? { "request.id": requestId } : {}),
					}),
					t,
				);
				eventCount++;
			}
			endMs = t;
			models = [...used];
			active = Math.round((t - startMs) / 60_000 / 2);
			rollupEvents = turns;
			usage = {
				inputTokens: totals.in,
				outputTokens: totals.out,
				cacheCreationTokens: totals.cc,
				cacheReadTokens: totals.cr,
				totalTokens: totals.in + totals.out + totals.cc + totals.cr,
				...(models[0] ? { model: models[0] } : {}),
				...(chance(0.3) ? { costUsd: 0.42 } : {}),
			};
		}

		const repos = repositories("acme", repo);
		const context = {
			...(models.length ? { models } : {}),
			...(branches ? { branches } : {}),
			...(repos ? { repositories: repos } : {}),
			...(refs ? { refs } : {}),
		};
		const entryId = randomUUID();
		const duration =
			endMs === null ? int(1, 90) : Math.round((endMs - startMs) / 60_000);
		insertEntry.run(
			entryId,
			ws,
			user,
			projectId,
			agentId,
			sessionId,
			Math.min(duration, 1440),
			active,
			usage ? JSON.stringify(usage) : null,
			Object.keys(context).length ? JSON.stringify(context) : null,
			rollupEvents,
			description,
			startMs,
			endMs,
			endMs ?? startMs,
			endMs ?? startMs,
		);
		const entries = entriesByUserWs.get(`${user}:${ws}`);
		if (entries && chance(0.15)) {
			insertLink.run(pick(entries), entryId, endMs ?? startMs);
			linkCount++;
		}
	}

	// A few orphan events (their session's entry was never written).
	const anyUser = users[0] as string;
	for (let i = 0; i < 25; i++) {
		insertEvent.run(
			randomUUID(),
			(agentsByUser.get(anyUser) as string[])[0] as string,
			(wsByUser.get(anyUser) as string[])[0] as string,
			`orphan-${randomUUID()}`,
			`msg_${randomUUID()}`,
			now - DAY_MS,
			MODELS[0] as string,
			JSON.stringify({ input_tokens: 1, output_tokens: 1 }),
			null,
			null,
			now - DAY_MS,
		);
		eventCount++;
	}
	db.exec("COMMIT");

	// Sessions whose project was deleted afterwards (V1 keeps them, project null).
	const deletable = db
		.prepare(
			`SELECT p.id FROM projects p
			 WHERE NOT EXISTS (SELECT 1 FROM work_entries e WHERE e.project_id = p.id)
			 LIMIT 1`,
		)
		.get() as { id: string } | undefined;
	if (deletable)
		db.prepare("DELETE FROM projects WHERE id = ?").run(deletable.id);

	db.close();
	console.log(
		`Added ${agentCount} agents, ${SESSIONS} sessions, ${eventCount} events, ${linkCount} work-entry links (seed ${SEED}).`,
	);
}

main();
