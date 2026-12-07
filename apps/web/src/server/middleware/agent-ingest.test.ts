import { env } from "cloudflare:workers";
import { afterEach, expect, it } from "vitest";

import { appFetch, issueIngestToken, signUpUser } from "../../../test/helpers";

const settings = env as Env & { AGENT_INGEST_ENABLED?: string };

afterEach(() => {
	delete settings.AGENT_INGEST_ENABLED;
});

function post(path: string, body: unknown, token?: string) {
	return appFetch(path, {
		method: "POST",
		headers: {
			"content-type": "application/json",
			...(token ? { authorization: `Bearer ${token}` } : {}),
		},
		body: JSON.stringify(body),
	});
}

it("turns connecting and V2 agent ingest off when the deployment says so", async () => {
	const cookie = await signUpUser("ada", "ada@example.com");
	const { token } = await issueIngestToken(cookie);
	settings.AGENT_INGEST_ENABLED = "false";

	const responses = await Promise.all([
		post("/api/v2/connect", { machineName: "laptop" }),
		post("/api/v2/connect/token", { deviceCode: "x" }),
		appFetch("/api/v2/connection", {
			headers: { authorization: `Bearer ${token}` },
		}),
		post("/api/v2/otlp/v1/logs", { resourceLogs: [] }, token),
		post("/api/v2/otlp/v1/metrics", { resourceMetrics: [] }, token),
		post(
			"/api/v2/ingest/agent-sessions",
			{ product: "claude_code", sessionId: "s1" },
			token,
		),
	]);
	for (const res of responses) {
		expect(res.status).toBe(403);
		expect(await res.json()).toEqual({
			error: {
				code: "forbidden",
				message: "Agent capture is turned off on this deployment",
			},
		});
	}

	// The user can still see and revoke their connected machines.
	const list = await appFetch("/api/v2/ingest-tokens", { headers: { cookie } });
	expect(list.status).toBe(200);
});

it("keeps agent ingest on for any other value", async () => {
	const cookie = await signUpUser("bob", "bob@example.com");
	const { token } = await issueIngestToken(cookie);
	for (const value of [undefined, "", "true"]) {
		if (value === undefined) delete settings.AGENT_INGEST_ENABLED;
		else settings.AGENT_INGEST_ENABLED = value;
		const res = await post("/api/v2/otlp/v1/logs", { resourceLogs: [] }, token);
		expect(res.status).toBe(200);
		expect((await post("/api/v2/connect", { machineName: "m" })).status).toBe(
			201,
		);
	}
});
