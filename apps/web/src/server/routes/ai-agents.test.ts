import type { AgentSession, AiAgent } from "@spantail/core";
import { expect, it } from "vitest";

import {
	apiGet,
	apiJson,
	appFetch,
	issueIngestToken,
	signUpUser,
} from "../../../test/helpers";

async function connect(name: string) {
	const cookie = await signUpUser(name, `${name}@example.com`);
	return { cookie, ...(await issueIngestToken(cookie, `${name}-mac`)) };
}

async function ingest(token: string, body: unknown) {
	const res = await appFetch("/api/v2/ingest/agent-sessions", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			authorization: `Bearer ${token}`,
		},
		body: JSON.stringify(body),
	});
	expect(res.status).toBe(204);
}

const nanos = (iso: string) => `${Date.parse(iso)}000000`;

/** One Claude Code OTel event carrying the given account attributes. */
async function otlp(
	token: string,
	sessionId: string,
	account: Record<string, string>,
) {
	const attrs = {
		"session.id": sessionId,
		"event.name": "user_prompt",
		...account,
	};
	const res = await appFetch("/api/v2/otlp/v1/logs", {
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
							{ key: "service.name", value: { stringValue: "claude-code" } },
						],
					},
					scopeLogs: [
						{
							logRecords: [
								{
									timeUnixNano: nanos("2026-12-04T02:41:00Z"),
									body: { stringValue: "claude_code.user_prompt" },
									attributes: Object.entries(attrs).map(([key, v]) => ({
										key,
										value: { stringValue: v },
									})),
								},
							],
						},
					],
				},
			],
		}),
	});
	expect(res.status).toBe(200);
}

async function agents(cookie: string): Promise<AiAgent[]> {
	const res = await apiGet("/api/v2/agents", cookie);
	expect(res.status).toBe(200);
	return res.json();
}

async function ownSessions(cookie: string): Promise<AgentSession[]> {
	const res = await apiGet("/api/v2/agent-sessions?unclassified=true", cookie);
	expect(res.status).toBe(200);
	return res.json();
}

it("runs a session as the unknown-account agent until its account is known, then as the seat", async () => {
	const { cookie, token } = await connect("ada");
	await ingest(token, {
		product: "claude_code",
		sessionId: "s1",
		startedAt: "2026-12-04T01:00:00Z",
	});
	expect(await agents(cookie)).toMatchObject([
		{ product: "claude_code", kind: "unknown", accountId: null },
	]);

	// The transcript re-read names the seat.
	await ingest(token, {
		product: "claude_code",
		sessionId: "s1",
		account: { id: "acct-uuid-1" },
	});
	// OTel's facts merge with it: the plan stays per session.
	await otlp(token, "s1", {
		"user.account_uuid": "acct-uuid-1",
		"organization.id": "org-1",
		"anthropic.plan": "team",
	});
	// A later hook without account facts does not move it back.
	await ingest(token, { product: "claude_code", sessionId: "s1" });

	// The unknown-account agent no longer runs any session, so it is not listed.
	const [seat, ...rest] = await agents(cookie);
	expect(rest).toEqual([]);
	expect(seat).toMatchObject({
		product: "claude_code",
		kind: "seat",
		name: null,
		ordinal: null,
		accountId: "acct-uuid-1",
		plan: "team",
		organizationId: "org-1",
	});
	const [session] = await ownSessions(cookie);
	// The session shows its agent's name and product, nothing of the account.
	expect(session?.agent).toEqual({
		id: seat?.id,
		product: "claude_code",
		kind: "seat",
		name: null,
		ordinal: null,
	});
});

it("keeps one agent per (user, product, account), with ordinals among seats", async () => {
	const { cookie, token } = await connect("bob");
	const codex = (sessionId: string, id: string, plan: string) =>
		ingest(token, {
			product: "codex",
			sessionId,
			startedAt: "2026-12-04T01:00:00Z",
			account: { id, plan },
		});
	await codex("c1", "ws-1", "plus");
	await codex("c2", "ws-1", "pro"); // a plan change is the same seat
	await codex("c3", "ws-2", "business");
	// The same account in another product is another agent.
	await ingest(token, {
		product: "claude_code",
		sessionId: "c1",
		account: { id: "ws-1" },
	});

	const list = await agents(cookie);
	expect(list.map((a) => [a.product, a.accountId, a.ordinal, a.plan])).toEqual([
		["claude_code", "ws-1", null, null],
		["codex", "ws-1", 1, "pro"],
		["codex", "ws-2", 2, "business"],
	]);
});

it("lets only the agent's user rename it", async () => {
	const { cookie, token } = await connect("cy");
	const other = await connect("dee");
	await ingest(token, { product: "codex", sessionId: "c1" });
	const [agent] = await agents(cookie);
	const path = `/api/v2/agents/${agent?.id}`;

	expect(
		(await apiJson("PATCH", path, { name: "  Night shift " }, other.cookie))
			.status,
	).toBe(404);
	expect(
		(await apiJson("PATCH", path, { name: "x".repeat(51) }, cookie)).status,
	).toBe(400);
	expect(
		(await apiJson("PATCH", path, { name: "  Night shift " }, cookie)).status,
	).toBe(204);
	expect((await ownSessions(cookie))[0]?.agent?.name).toBe("Night shift");
	expect(await agents(other.cookie)).toEqual([]);

	// An empty name removes the given name.
	expect((await apiJson("PATCH", path, { name: "" }, cookie)).status).toBe(204);
	expect((await agents(cookie))[0]?.name).toBeNull();
});
