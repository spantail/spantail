import { env } from "cloudflare:workers";
import { createDb, schema } from "@spantail/db";
import { expect, it } from "vitest";

import { appFetch, issueIngestToken, signUpUser } from "../../../test/helpers";

// Codex sessions (docs/data-model.md, OTel GenAI mapping): OTel logs give
// provisional model calls; hooks and the re-read of Codex's session files give
// the authoritative calls, turn durations, and repository facts.

const db = () => createDb(env.DB);

async function connect(name: string) {
	const cookie = await signUpUser(name, `${name}@example.com`);
	return issueIngestToken(cookie, `${name}-mac`);
}

type Attr = string | number;

/** One Codex log record, as Codex exports it (time in `event.timestamp`). */
function codexRecord(name: string, at: string, extra: Record<string, Attr>) {
	const attributes: Record<string, Attr> = {
		"event.name": name,
		"event.timestamp": at,
		"conversation.id": "c1",
		"app.version": "0.167.0",
		auth_mode: "Chatgpt",
		"user.account_id": "acct-9",
		"user.email": "someone@example.com",
		model: "gpt-6.1-sol",
		...extra,
	};
	return {
		timeUnixNano: "0",
		eventName: "event otel/src/events/session_telemetry.rs:1143",
		attributes: Object.entries(attributes).map(([key, v]) => ({
			key,
			value: { stringValue: String(v) },
		})),
	};
}

/** A `response.completed` model call: 1000 input of which 600 cached. */
const completed = (at: string) =>
	codexRecord("codex.sse_event", at, {
		"event.kind": "response.completed",
		input_token_count: "1000",
		cached_token_count: "600",
		cache_write_token_count: "0",
		output_token_count: "50",
	});

function otlp(token: string, ...records: ReturnType<typeof codexRecord>[]) {
	return appFetch("/api/otlp/v1/logs", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			authorization: `Bearer ${token}`,
		},
		body: JSON.stringify({
			resourceLogs: [
				{
					resource: {
						attributes: [
							{ key: "service.name", value: { stringValue: "codex_exec" } },
						],
					},
					scopeLogs: [{ logRecords: records }],
				},
			],
		}),
	});
}

function ingest(token: string, body: Record<string, unknown>) {
	return appFetch("/api/v2/ingest/agent-sessions", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			authorization: `Bearer ${token}`,
		},
		body: JSON.stringify({ product: "codex", productSessionId: "c1", ...body }),
	});
}

/** A model call as re-read from Codex's `token_usage_record`. */
const reread = (requestId: string, timestamp: string, outputTokens = 50) => ({
	requestId,
	timestamp,
	model: "gpt-6.1-sol",
	inputTokens: 400,
	outputTokens,
	cacheReadTokens: 600,
	cacheCreationTokens: 0,
});

async function session() {
	const [row] = await db().select().from(schema.agentSessions).all();
	if (!row) throw new Error("no session");
	const events = (
		await db().select().from(schema.agentSessionEvents).all()
	).filter((e) => e.agentSessionId === row.id);
	return { ...row, events };
}

it("records a Codex conversation from its OTel logs, without tool content", async () => {
	const { token, user } = await connect("ada");
	const res = await otlp(
		token,
		codexRecord("codex.conversation_starts", "2026-12-04T02:46:58.750Z", {
			mcp_servers: "context7",
		}),
		codexRecord("codex.tool_result", "2026-12-04T02:47:04.545Z", {
			arguments: '{"cmd":"echo secret-command"}',
			output: "secret-output",
		}),
		completed("2026-12-04T02:47:04.297Z"),
	);
	expect(res.status).toBe(200);

	const s = await session();
	expect(s).toMatchObject({
		userId: user.id,
		product: "codex",
		productSessionId: "c1",
		workspaceId: null,
		startedAt: new Date("2026-12-04T02:46:58.750Z"),
		endedAt: new Date("2026-12-04T02:47:04.545Z"),
		providerAccount: { accountId: "acct-9", authMode: "Chatgpt" },
		usage: [
			{
				model: "gpt-6.1-sol",
				inputTokens: 400,
				outputTokens: 50,
				cacheReadTokens: 600,
				cacheCreationTokens: 0,
			},
		],
		agentTimeMs: null,
	});
	expect(s.events.map((e) => e.requestId)).toEqual([
		"otel:2026-12-04T02:47:04.297Z",
	]);
	const stored = JSON.stringify(
		await env.DB.prepare(
			"select * from agent_sessions, agent_session_events",
		).all(),
	);
	expect(stored).not.toMatch(/secret-|someone@example|context7/);
});

it("replaces the OTel calls a re-read covers, in either order, and never double-counts", async () => {
	const { token } = await connect("ben");
	await otlp(
		token,
		completed("2026-12-04T02:47:04.297Z"),
		completed("2026-12-04T02:47:06.336Z"),
	);
	// The re-read covers up to the first call, with a different count.
	expect(
		(
			await ingest(token, {
				events: [reread("resp_1", "2026-12-04T02:47:04.297Z", 70)],
			})
		).status,
	).toBe(204);
	let s = await session();
	expect(s.events.map((e) => e.requestId).sort()).toEqual([
		"otel:2026-12-04T02:47:06.336Z",
		"resp_1",
	]);
	expect(s.usage?.[0]?.outputTokens).toBe(70 + 50);

	// An OTel call the re-read already covers, arriving late, is dropped.
	await otlp(token, completed("2026-12-04T02:47:03.000Z"));
	s = await session();
	expect(s.events).toHaveLength(2);

	// The next re-read covers the rest; repeating it changes nothing.
	const full = {
		events: [
			reread("resp_1", "2026-12-04T02:47:04.297Z", 70),
			reread("resp_2", "2026-12-04T02:47:06.336Z", 5),
		],
	};
	await ingest(token, full);
	await ingest(token, full);
	s = await session();
	expect(s.events.map((e) => e.requestId).sort()).toEqual(["resp_1", "resp_2"]);
	expect(s.usage).toEqual([
		{
			model: "gpt-6.1-sol",
			inputTokens: 800,
			outputTokens: 75,
			cacheReadTokens: 1200,
			cacheCreationTokens: 0,
		},
	]);
});

it("sums completed turns into agent time, counting a repeated turn once", async () => {
	const { token } = await connect("cy");
	const first = {
		startedAt: "2026-12-04T02:47:00.520Z",
		endedAt: "2026-12-04T02:47:06.433Z",
		durationMs: 5936,
	};
	const second = {
		startedAt: "2026-12-04T02:48:00.000Z",
		endedAt: "2026-12-04T02:48:02.000Z",
		durationMs: 2000,
	};
	// A hook reports the first turn; the re-read reports both.
	await ingest(token, { turns: [first] });
	expect((await session()).agentTimeMs).toBe(5936);
	await ingest(token, { turns: [first, second] });
	const s = await session();
	expect(s.agentTimeMs).toBe(7936);
	expect(s.usage).toBeNull();
	expect(s.endedAt).toEqual(new Date(second.endedAt));

	const claude = await appFetch("/api/v2/ingest/agent-sessions", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			authorization: `Bearer ${token}`,
		},
		body: JSON.stringify({
			product: "claude_code",
			productSessionId: "s1",
			turns: [first],
		}),
	});
	expect(claude.status).toBe(400);
});

it("stays unclassified until its repository arrives, then resolves it", async () => {
	const { token, user } = await connect("dee");
	const workspaceId = crypto.randomUUID();
	const projectId = crypto.randomUUID();
	await db()
		.insert(schema.workspaces)
		.values({ id: workspaceId, slug: "acme", name: "Acme" });
	await db()
		.insert(schema.projects)
		.values({ id: projectId, workspaceId, slug: "app", name: "App" });
	await db()
		.insert(schema.workspaceMembers)
		.values({ workspaceId, userId: user.id, role: "member" });
	await db().insert(schema.githubRepoMappings).values({
		id: crypto.randomUUID(),
		repoFullName: "acme/app",
		source: "manual",
		workspaceId,
		projectId,
	});

	await otlp(token, completed("2026-12-04T02:47:04.297Z"));
	expect(await session()).toMatchObject({ workspaceId: null });

	// The session-start hook (or the re-read) reports the repository facts.
	await ingest(token, {
		repositoryUrl: "git@github.com:acme/app.git",
		branch: "feature/x",
		title: "Fix the login bug",
	});
	const s = await session();
	expect(s).toMatchObject({
		workspaceId,
		projectId,
		destinationSource: "mapping",
		repositoryUrl: "https://github.com/acme/app",
		branches: ["feature/x"],
		title: "Fix the login bug",
	});
	expect(s.events.every((e) => e.workspaceId === workspaceId)).toBe(true);
});
