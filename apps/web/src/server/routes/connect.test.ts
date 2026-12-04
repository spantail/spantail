import type { ConnectStart } from "@spantail/core";
import { expect, it } from "vitest";

import {
	apiGet,
	apiJson,
	appFetch,
	issueIngestToken,
	signUpUser,
} from "../../../test/helpers";

async function start(body: unknown): Promise<ConnectStart> {
	const res = await apiJson("POST", "/api/v2/connect", body);
	expect(res.status).toBe(201);
	return (await res.json()) as ConnectStart;
}

function poll(deviceCode: string) {
	return apiJson("POST", "/api/v2/connect/token", { deviceCode });
}

function decide(userCode: string, action: "approve" | "deny", cookie: string) {
	return apiJson(
		"POST",
		`/api/v2/connect/requests/${userCode}/${action}`,
		undefined,
		cookie,
	);
}

function check(token: string) {
	return appFetch("/api/v2/connection", {
		headers: { authorization: `Bearer ${token}` },
	});
}

it("connects a machine: start, approve in the browser, receive the token once", async () => {
	const ada = await signUpUser("ada", "ada@example.com");
	const req = await start({ machineName: "ada-mac" });
	expect(req.userCode).toMatch(/^[A-Z]{4}-[A-Z]{4}$/);
	expect(req.verificationUri).toBe("https://example.com/connect");
	expect(req.verificationUriComplete).toBe(
		`https://example.com/connect?code=${req.userCode}`,
	);

	expect(await (await poll(req.deviceCode)).json()).toEqual({
		status: "pending",
	});

	// The approval page reads the request, accepting the code as typed.
	const typed = req.userCode.toLowerCase().replace("-", " ");
	const shown = await apiGet(`/api/v2/connect/requests/${typed}`, ada);
	expect(shown.status).toBe(200);
	expect(await shown.json()).toMatchObject({
		userCode: req.userCode,
		machineName: "ada-mac",
	});

	expect((await decide(req.userCode, "approve", ada)).status).toBe(204);

	const res = await poll(req.deviceCode);
	expect(res.status).toBe(200);
	const body = (await res.json()) as {
		status: string;
		token: string;
		machineName: string;
		user: { name: string };
	};
	expect(body).toMatchObject({
		status: "connected",
		machineName: "ada-mac",
		user: { name: "ada" },
	});
	expect(body.token.startsWith("spantail_uit_")).toBe(true);
	expect((await check(body.token)).status).toBe(200);

	// The token is handed out exactly once.
	expect((await poll(req.deviceCode)).status).toBe(404);
	expect((await decide(req.userCode, "approve", ada)).status).toBe(404);
});

it("tells the client when the user denies the request", async () => {
	const ada = await signUpUser("ada", "ada@example.com");
	const req = await start({ machineName: "box" });
	expect((await decide(req.userCode, "deny", ada)).status).toBe(204);
	expect((await poll(req.deviceCode)).status).toBe(403);
	expect((await poll(req.deviceCode)).status).toBe(404);
});

it("requires a browser session to read or approve a request", async () => {
	const ada = await signUpUser("ada", "ada@example.com");
	const req = await start({ machineName: "box" });
	expect(
		(await apiGet(`/api/v2/connect/requests/${req.userCode}`)).status,
	).toBe(401);
	expect(
		(
			await apiJson(
				"POST",
				`/api/v2/connect/requests/${req.userCode}/approve`,
				undefined,
			)
		).status,
	).toBe(401);
	// An ingest token cannot approve another machine.
	const { token } = await issueIngestToken(ada);
	const res = await appFetch(
		`/api/v2/connect/requests/${req.userCode}/approve`,
		{ method: "POST", headers: { authorization: `Bearer ${token}` } },
	);
	expect(res.status).toBe(403);
});

it("answers 404 for an unknown device code or user code", async () => {
	const ada = await signUpUser("ada", "ada@example.com");
	expect((await poll("spantail_dc_unknown")).status).toBe(404);
	expect((await apiGet("/api/v2/connect/requests/BCDF-GHJK", ada)).status).toBe(
		404,
	);
	expect((await apiGet("/api/v2/connect/requests/nope", ada)).status).toBe(404);
});

it("replaces the token a reconnecting machine presents", async () => {
	const ada = await signUpUser("ada", "ada@example.com");
	const old = await issueIngestToken(ada, "ada-mac");
	const other = await issueIngestToken(ada, "ada-server");

	const req = await start({ machineName: "ada-mac", currentToken: old.token });
	await decide(req.userCode, "approve", ada);
	const { token } = (await (await poll(req.deviceCode)).json()) as {
		token: string;
	};

	expect((await check(old.token)).status).toBe(401);
	expect((await check(other.token)).status).toBe(200);
	expect((await check(token)).status).toBe(200);
	const list = (await (await apiGet("/api/v2/ingest-tokens", ada)).json()) as {
		machineName: string;
	}[];
	expect(list.map((t) => t.machineName).sort()).toEqual([
		"ada-mac",
		"ada-server",
	]);
});

it("keeps an earlier token when the client presents none", async () => {
	const ada = await signUpUser("ada", "ada@example.com");
	const old = await issueIngestToken(ada, "ada-mac");
	const req = await start({ machineName: "ada-mac" });
	await decide(req.userCode, "approve", ada);
	await poll(req.deviceCode);
	expect((await check(old.token)).status).toBe(200);
});

it("never revokes another user's token presented by a client", async () => {
	await signUpUser("admin", "admin@example.com");
	const ada = await signUpUser("ada", "ada@example.com");
	const bob = await signUpUser("bob", "bob@example.com");
	const adaToken = await issueIngestToken(ada);
	const req = await start({ machineName: "x", currentToken: adaToken.token });
	await decide(req.userCode, "approve", bob);
	expect((await poll(req.deviceCode)).status).toBe(200);
	expect((await check(adaToken.token)).status).toBe(200);
});

it("validates the machine name", async () => {
	expect(
		(await apiJson("POST", "/api/v2/connect", { machineName: "" })).status,
	).toBe(400);
	expect(
		(await apiJson("POST", "/api/v2/connect", { machineName: "x".repeat(101) }))
			.status,
	).toBe(400);
});
