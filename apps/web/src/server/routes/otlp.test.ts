import { env } from "cloudflare:workers";
import {
	createDb,
	deleteUser,
	revokeUserIngestToken,
	schema,
} from "@spantail/db";
import { expect, it } from "vitest";

import {
	apiJson,
	appFetch,
	issueIngestToken,
	signUpUser,
} from "../../../test/helpers";

async function connect(name: string) {
	const cookie = await signUpUser(name, `${name}@example.com`);
	return { cookie, ...(await issueIngestToken(cookie, `${name}-mac`)) };
}

const nanos = (iso: string) => `${Date.parse(iso)}000000`;
type Value = string | number | boolean;
const attributes = (o: Record<string, Value>) =>
	Object.entries(o).map(([key, v]) => ({
		key,
		value:
			typeof v === "string"
				? { stringValue: v }
				: typeof v === "boolean"
					? { boolValue: v }
					: Number.isInteger(v)
						? { intValue: String(v) }
						: { doubleValue: v },
	}));
const resource = { attributes: attributes({ "service.name": "claude-code" }) };

// Facts Claude Code puts on every record, including ones that must not be
// stored or used to decide the user.
const common = (sessionId: string) => ({
	"session.id": sessionId,
	"user.email": "claimed@example.com",
	"user.account_id": "acct-1",
	"organization.id": "org-1",
	"anthropic.provider": "firstParty",
	"anthropic.plan": "team",
	"vcs.repository.url.full": "https://github.com/acme/app",
});

function logsBody(sessionId: string, requestIds: string[]) {
	return {
		resourceLogs: [
			{
				resource,
				scopeLogs: [
					{
						logRecords: [
							{
								timeUnixNano: nanos("2026-12-04T02:40:00Z"),
								body: { stringValue: "claude_code.user_prompt" },
								attributes: attributes({
									...common(sessionId),
									prompt: "SECRET-PROMPT",
									prompt_text: "SECRET-PROMPT",
								}),
							},
							...requestIds.map((requestId, i) => ({
								timeUnixNano: nanos(`2026-12-04T02:4${i + 1}:00Z`),
								body: { stringValue: "claude_code.api_request" },
								attributes: attributes({
									...common(sessionId),
									model: "claude-opus-5-5",
									input_tokens: 2,
									output_tokens: 70,
									cache_read_tokens: 100,
									cache_creation_tokens: 30,
									cost_usd: 0.25,
									request_id: requestId,
									tool_input: "SECRET-TOOL-INPUT",
								}),
							})),
						],
					},
				],
			},
		],
	};
}

function metricsBody(sessionId: string, seconds: number, start: string) {
	return {
		resourceMetrics: [
			{
				resource,
				scopeMetrics: [
					{
						metrics: [
							{
								name: "claude_code.active_time.total",
								sum: {
									aggregationTemporality: 1,
									dataPoints: ["cli", "user"].map((type) => ({
										startTimeUnixNano: nanos(start),
										timeUnixNano: nanos("2026-12-04T02:50:00Z"),
										asDouble: seconds,
										attributes: attributes({ ...common(sessionId), type }),
									})),
								},
							},
						],
					},
				],
			},
		],
	};
}

function post(
	signal: "logs" | "metrics",
	token: string | null,
	body: BodyInit,
	headers: Record<string, string> = { "content-type": "application/json" },
) {
	return appFetch(`/api/v2/otlp/v1/${signal}`, {
		method: "POST",
		headers: {
			...headers,
			...(token ? { authorization: `Bearer ${token}` } : {}),
		},
		body,
	});
}

const sessions = () =>
	createDb(env.DB).select().from(schema.agentSessions).all();
const events = () =>
	createDb(env.DB).select().from(schema.agentSessionEvents).all();

it("records a Claude Code session as the token's user, unclassified", async () => {
	const { token, tokenId, user } = await connect("ada");
	const logs = JSON.stringify(logsBody("s1", ["req_1", "req_2"]));
	const metrics = JSON.stringify(
		metricsBody("s1", 2.5, "2026-12-04T02:39:00Z"),
	);

	const res = await post("logs", token, logs);
	expect(res.status).toBe(200);
	expect(await res.json()).toEqual({});
	expect((await post("metrics", token, metrics)).status).toBe(200);
	// A re-sent batch (Claude Code retries on 429/5xx) changes nothing.
	expect((await post("logs", token, logs)).status).toBe(200);
	expect((await post("metrics", token, metrics)).status).toBe(200);

	const [session, ...rest] = await sessions();
	expect(rest).toEqual([]);
	expect(session).toMatchObject({
		userId: user.id,
		ingestTokenId: tokenId,
		agent: "claude_code",
		externalSessionId: "s1",
		workspaceId: null,
		projectId: null,
		repositoryUrl: "https://github.com/acme/app",
		providerAccount: {
			provider: "firstParty",
			accountId: "acct-1",
			organizationId: "org-1",
			plan: "team",
		},
		usage: [
			{
				model: "claude-opus-5-5",
				inputTokens: 4,
				outputTokens: 140,
				cacheReadTokens: 200,
				cacheCreationTokens: 60,
			},
		],
		// type=cli only; type=user is a person's time.
		agentTimeMs: 2500,
		startedAt: new Date("2026-12-04T02:39:00Z"),
		endedAt: new Date("2026-12-04T02:42:00Z"),
	});
	const stored = await events();
	expect(stored).toHaveLength(2);
	expect(stored.every((e) => e.ingestTokenId === tokenId)).toBe(true);

	// A further metrics interval adds to the agent time.
	await post(
		"metrics",
		token,
		JSON.stringify(metricsBody("s1", 1, "2026-12-04T02:45:00Z")),
	);
	expect((await sessions())[0]?.agentTimeMs).toBe(3500);
});

it("never stores conversation content, cost, or the claimed email", async () => {
	const { token } = await connect("bob");
	await post("logs", token, JSON.stringify(logsBody("s1", ["req_1"])));
	const dump = JSON.stringify(
		await env.DB.batch([
			env.DB.prepare("select * from agent_sessions"),
			env.DB.prepare("select * from agent_session_events"),
		]),
	);
	expect(dump).not.toMatch(/SECRET|claimed@example\.com|0\.25/);
});

it("separates the same session id under two users", async () => {
	const ada = await connect("ada");
	const bob = await connect("bob");
	await post("logs", ada.token, JSON.stringify(logsBody("same", ["r1"])));
	await post("logs", bob.token, JSON.stringify(logsBody("same", ["r1"])));
	const rows = await sessions();
	expect(rows.map((s) => s.userId).sort()).toEqual(
		[ada.user.id, bob.user.id].sort(),
	);
});

it("accepts a gzip-compressed export", async () => {
	const { token } = await connect("cy");
	const gz = await new Response(
		new Blob([JSON.stringify(logsBody("s1", ["r1"]))])
			.stream()
			.pipeThrough(new CompressionStream("gzip")),
	).arrayBuffer();
	const res = await post("logs", token, gz, {
		"content-type": "application/json",
		"content-encoding": "gzip",
	});
	expect(res.status).toBe(200);
	expect(await events()).toHaveLength(1);
});

it("answers protobuf with an empty protobuf response", async () => {
	const { token } = await connect("dee");
	const res = await post("logs", token, new Uint8Array(), {
		"content-type": "application/x-protobuf",
	});
	expect(res.status).toBe(200);
	expect(res.headers.get("content-type")).toBe("application/x-protobuf");
	expect((await res.arrayBuffer()).byteLength).toBe(0);
});

it("rejects requests it cannot attribute or read", async () => {
	const { token, cookie } = await connect("eve");
	const body = JSON.stringify(logsBody("s1", ["r1"]));
	expect((await post("logs", null, body)).status).toBe(401);
	// A signed-in browser session is not an ingest credential.
	const res = await appFetch("/api/v2/otlp/v1/logs", {
		method: "POST",
		headers: { cookie, "content-type": "application/json" },
		body,
	});
	expect(res.status).toBe(401);
	expect(
		(await post("logs", token, body, { "content-type": "text/plain" })).status,
	).toBe(415);
	expect((await post("logs", token, "{")).status).toBe(400);
	expect(
		(
			await post("logs", token, body, {
				"content-type": "application/json",
				"content-encoding": "br",
			})
		).status,
	).toBe(400);
	// Traces are not accepted.
	expect(
		(
			await appFetch("/api/v2/otlp/v1/traces", {
				method: "POST",
				headers: { authorization: `Bearer ${token}` },
				body: "{}",
			})
		).status,
	).toBe(404);
	expect(await sessions()).toEqual([]);
});

it("keeps the token reference after the token is revoked", async () => {
	const { token, tokenId, user } = await connect("fay");
	await post("logs", token, JSON.stringify(logsBody("s1", ["r1"])));
	const db = createDb(env.DB);
	await revokeUserIngestToken(db, user.id, tokenId);

	expect(
		(await post("logs", token, JSON.stringify(logsBody("s1", ["r2"])))).status,
	).toBe(401);
	const [session] = await sessions();
	expect(session?.ingestTokenId).toBe(tokenId);
	expect((await events()).map((e) => e.ingestTokenId)).toEqual([tokenId]);
	// The reference is never cascaded or nulled: the token row cannot go
	// while activity points at it.
	await expect(
		env.DB.prepare("delete from user_ingest_tokens where id = ?")
			.bind(tokenId)
			.run(),
	).rejects.toThrow();
});

it("removes a deleted user's sessions with their tokens", async () => {
	const { token, user } = await connect("gus");
	await post("logs", token, JSON.stringify(logsBody("s1", ["r1"])));
	expect(await deleteUser(createDb(env.DB), user.id)).toBe(true);
	expect(await sessions()).toEqual([]);
	expect(await events()).toEqual([]);
});

it("is not gated by the V1 AI agents switch", async () => {
	const admin = await signUpUser("root", "root@example.com");
	const off = await apiJson(
		"PATCH",
		"/api/v1/instance/agents",
		{ agentsEnabled: false },
		admin,
	);
	expect(off.status).toBe(200);
	const { token } = await connect("hal");
	const res = await post("logs", token, JSON.stringify(logsBody("s1", ["r1"])));
	expect(res.status).toBe(200);
});

it("stores exports larger than one insert chunk", async () => {
	const { token } = await connect("ivy");
	const requestIds = Array.from({ length: 30 }, (_, i) => `req_${i}`);
	const logs = logsBody("s1", requestIds);
	// Spread the calls over valid times (the fixture's minute only goes to 9).
	for (const [i, record] of (
		logs.resourceLogs[0]?.scopeLogs[0]?.logRecords ?? []
	).entries()) {
		record.timeUnixNano = nanos(
			new Date(Date.parse("2026-12-04T02:00:00Z") + i * 1000).toISOString(),
		);
	}
	expect((await post("logs", token, JSON.stringify(logs))).status).toBe(200);
	const metrics = metricsBody("s1", 1, "2026-12-04T02:39:00Z");
	const sum = metrics.resourceMetrics[0]?.scopeMetrics[0]?.metrics[0]?.sum;
	if (!sum) throw new Error("fixture");
	sum.dataPoints = Array.from({ length: 60 }, (_, i) => ({
		...(sum.dataPoints[0] as (typeof sum.dataPoints)[number]),
		startTimeUnixNano: nanos(
			new Date(Date.parse("2026-12-04T02:00:00Z") + i * 1000).toISOString(),
		),
	}));
	expect((await post("metrics", token, JSON.stringify(metrics))).status).toBe(
		200,
	);
	expect(await events()).toHaveLength(30);
	const [session] = await sessions();
	expect(session?.usage?.[0]?.outputTokens).toBe(30 * 70);
	expect(session?.agentTimeMs).toBe(60_000);
});
