import { env } from "cloudflare:workers";
import { createDb, schema } from "@spantail/db";
import { expect, it } from "vitest";

import { appFetch, issueIngestToken, signUpUser } from "../../../test/helpers";

async function connect(name: string) {
	const cookie = await signUpUser(name, `${name}@example.com`);
	return { cookie, ...(await issueIngestToken(cookie, `${name}-mac`)) };
}

function ingest(token: string | null, body: unknown) {
	return appFetch("/api/v2/ingest/agent-sessions", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			...(token ? { authorization: `Bearer ${token}` } : {}),
		},
		body: JSON.stringify(body),
	});
}

const nanos = (iso: string) => `${Date.parse(iso)}000000`;

/** Claude Code's OTel export of one model call (the shape OTLP ingest maps). */
function otlpLogs(sessionId: string, requestId: string, at: string) {
	const attrs = {
		"session.id": sessionId,
		model: "claude-opus-5-5",
		input_tokens: 2,
		output_tokens: 70,
		cache_read_tokens: 100,
		cache_creation_tokens: 30,
		request_id: requestId,
	};
	return {
		resourceLogs: [
			{
				resource: {
					attributes: [
						{ key: "service.name", value: { stringValue: "claude-code" } },
					],
				},
				scopeLogs: [
					{
						logRecords: [
							{
								timeUnixNano: nanos(at),
								body: { stringValue: "claude_code.api_request" },
								attributes: Object.entries(attrs).map(([key, v]) => ({
									key,
									value:
										typeof v === "number"
											? { intValue: String(v) }
											: { stringValue: v },
								})),
							},
						],
					},
				],
			},
		],
	};
}

/** The same model call as re-read from the transcript. */
const reread = (requestId: string, timestamp: string) => ({
	requestId,
	timestamp,
	model: "claude-opus-5-5",
	inputTokens: 2,
	outputTokens: 70,
	cacheReadTokens: 100,
	cacheCreationTokens: 30,
});

const sessions = () =>
	createDb(env.DB).select().from(schema.agentSessions).all();
const events = () =>
	createDb(env.DB).select().from(schema.agentSessionEvents).all();

it("completes a session whose OTLP export was partly lost, without duplicates", async () => {
	const { token, tokenId, user } = await connect("ada");
	// Only the first model call reached the OTLP endpoint.
	const otlp = await appFetch("/api/otlp/v1/logs", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			authorization: `Bearer ${token}`,
		},
		body: JSON.stringify(otlpLogs("s1", "req_1", "2026-12-04T02:41:00Z")),
	});
	expect(otlp.status).toBe(200);

	// The re-read sends every call in the transcript, twice.
	const body = {
		product: "claude_code",
		productSessionId: "s1",
		branch: "feature/x",
		repositoryUrl: "git@github.com:acme/app.git",
		events: [
			reread("req_1", "2026-12-04T02:41:00Z"),
			reread("req_2", "2026-12-04T02:43:00Z"),
		],
	};
	expect((await ingest(token, body)).status).toBe(204);
	expect((await ingest(token, body)).status).toBe(204);

	const [session, ...rest] = await sessions();
	expect(rest).toEqual([]);
	expect(session).toMatchObject({
		userId: user.id,
		ingestTokenId: tokenId,
		productSessionId: "s1",
		workspaceId: null,
		repositoryUrl: "https://github.com/acme/app",
		usage: [
			{
				model: "claude-opus-5-5",
				inputTokens: 4,
				outputTokens: 140,
				cacheReadTokens: 200,
				cacheCreationTokens: 60,
			},
		],
		startedAt: new Date("2026-12-04T02:41:00Z"),
		endedAt: new Date("2026-12-04T02:43:00Z"),
	});
	expect(await events()).toHaveLength(2);
});

it("records hook facts: start, end, and the claimed bot name, merged per field", async () => {
	const { token } = await connect("bob");
	const start = {
		product: "claude_code",
		productSessionId: "s1",
		startedAt: "2026-12-04T01:00:00Z",
		botName: "nightly-bot",
	};
	expect((await ingest(token, start)).status).toBe(204);
	// Repeated, and a later call without the bot name: nothing is lost.
	expect((await ingest(token, start)).status).toBe(204);
	const end = {
		product: "claude_code",
		productSessionId: "s1",
		endedAt: "2026-12-04T02:00:00Z",
	};
	expect((await ingest(token, end)).status).toBe(204);
	// An out-of-order earlier end never moves the end back.
	expect(
		(await ingest(token, { ...end, endedAt: "2026-12-04T01:30:00Z" })).status,
	).toBe(204);

	const [session, ...rest] = await sessions();
	expect(rest).toEqual([]);
	expect(session).toMatchObject({
		claimedBotName: "nightly-bot",
		startedAt: new Date("2026-12-04T01:00:00Z"),
		endedAt: new Date("2026-12-04T02:00:00Z"),
		usage: null,
		agentTimeMs: null,
	});
	expect(await events()).toEqual([]);
});

it("rejects content fields and other unknown fields", async () => {
	const { token } = await connect("cy");
	for (const extra of [
		{ prompt: "SECRET" },
		{ summary: "SECRET" },
		{ events: [{ ...reread("r1", "2026-12-04T01:00:00Z"), text: "SECRET" }] },
	]) {
		const res = await ingest(token, {
			product: "claude_code",
			productSessionId: "s1",
			...extra,
		});
		expect(res.status).toBe(400);
	}
	expect(await sessions()).toEqual([]);
});

it("rejects a project without its workspace and out-of-range times", async () => {
	const { token } = await connect("dee");
	const base = { product: "claude_code", productSessionId: "s1" };
	expect((await ingest(token, { ...base, projectId: "p1" })).status).toBe(400);
	expect(
		(await ingest(token, { ...base, startedAt: "2019-01-01T00:00:00Z" }))
			.status,
	).toBe(400);
	expect(await sessions()).toEqual([]);
});

it("accepts only a user ingest token", async () => {
	const { cookie } = await connect("eve");
	const body = { product: "claude_code", productSessionId: "s1" };
	expect((await ingest(null, body)).status).toBe(401);
	const res = await appFetch("/api/v2/ingest/agent-sessions", {
		method: "POST",
		headers: { "content-type": "application/json", cookie },
		body: JSON.stringify(body),
	});
	expect(res.status).toBe(401);
});

it("passes an explicit destination from a hook to destination resolution", async () => {
	const ada = await connect("fay");
	const other = await connect("gus");
	const db = createDb(env.DB);
	const place = async (slug: string, member: string) => {
		const workspaceId = crypto.randomUUID();
		const projectId = crypto.randomUUID();
		await db
			.insert(schema.workspaces)
			.values({ id: workspaceId, slug, name: slug });
		await db
			.insert(schema.projects)
			.values({ id: projectId, workspaceId, slug: "app", name: "App" });
		await db
			.insert(schema.workspaceMembers)
			.values({ workspaceId, userId: member, role: "member" });
		return { workspaceId, projectId };
	};
	const mine = await place("mine", ada.user.id);
	const theirs = await place("theirs", other.user.id);

	const base = { product: "claude_code", startedAt: "2026-12-04T01:00:00Z" };
	expect(
		(await ingest(ada.token, { ...base, productSessionId: "s1", ...mine }))
			.status,
	).toBe(204);
	// A workspace the user is not a member of leaves the session unclassified.
	expect(
		(await ingest(ada.token, { ...base, productSessionId: "s2", ...theirs }))
			.status,
	).toBe(204);

	const rows = await sessions();
	const byId = (id: string) => rows.find((s) => s.productSessionId === id);
	expect(byId("s1")).toMatchObject({
		workspaceId: mine.workspaceId,
		projectId: mine.projectId,
		destinationSource: "explicit",
	});
	expect(byId("s2")).toMatchObject({ workspaceId: null, projectId: null });
});

it("records the title, branches, and references, merged per field", async () => {
	const { token } = await connect("hal");
	const base = {
		product: "claude_code",
		productSessionId: "s1",
		startedAt: "2026-12-04T01:00:00Z",
	};
	const send = async (body: Record<string, unknown>) =>
		expect((await ingest(token, { ...base, ...body })).status).toBe(204);

	await send({ title: "Fix the login bug", branch: "main", refs: ["a", "b"] });
	await send({ branch: "feature/x", refs: ["b", "c", "c"] });
	// Repeated: nothing changes.
	await send({ branch: "main", refs: ["a"] });
	// A multi-line or overlong title is dropped and leaves the stored one.
	await send({ title: "Plan\nStep 1: read the code" });
	await send({ title: "x".repeat(201) });

	expect((await sessions())[0]).toMatchObject({
		title: "Fix the login bug",
		branches: ["main", "feature/x"],
		refs: ["a", "b", "c"],
	});

	// A later title replaces it.
	await send({ title: "Fix the login redirect" });
	expect((await sessions())[0]?.title).toBe("Fix the login redirect");
});

it("keeps at most 20 references, in order of first appearance", async () => {
	const { token } = await connect("ivy");
	const send = (refs: string[]) =>
		ingest(token, {
			product: "claude_code",
			productSessionId: "s1",
			startedAt: "2026-12-04T01:00:00Z",
			refs,
		});
	const first = Array.from({ length: 19 }, (_, i) => `r${i}`);
	expect((await send(first)).status).toBe(204);
	expect((await send(["r0", "r19", "r20"])).status).toBe(204);
	expect((await sessions())[0]?.refs).toEqual([...first, "r19"]);
});

it("records no new title while the user has titles turned off, and keeps stored ones", async () => {
	const { token, cookie } = await connect("jo");
	const body = {
		product: "claude_code",
		startedAt: "2026-12-04T01:00:00Z",
	};
	await ingest(token, { ...body, productSessionId: "s1", title: "Kept" });

	const off = await appFetch("/api/v2/me", {
		method: "PATCH",
		headers: { "content-type": "application/json", cookie },
		body: JSON.stringify({ recordAgentSessionTitles: false }),
	});
	expect(off.status).toBe(200);

	await ingest(token, { ...body, productSessionId: "s1", title: "Replaced?" });
	await ingest(token, {
		...body,
		productSessionId: "s2",
		title: "Secret plan",
	});

	const rows = await sessions();
	const byId = (id: string) => rows.find((s) => s.productSessionId === id);
	expect(byId("s1")?.title).toBe("Kept");
	expect(byId("s2")?.title).toBeNull();
});
