import { writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { expect, it } from "vitest";

import { createClient, resolveConnection } from "./client";
import { resolveConfigDir } from "./config";
import { saveSignin, signinPath } from "./signin-credentials";
import { createTestContext } from "./test-helpers";
import { MIN_SERVER_VERSION } from "./version";

const signin = {
	baseUrl: "https://signin.example.com",
	machineName: "laptop",
	ingestToken: "spantail_uit_signin",
	apiToken: "spantail_dat_signin",
};

it("uses the device's API token, never its ingest token", () => {
	const { ctx, configDir } = createTestContext();
	saveSignin(configDir, signin);

	expect(resolveConnection(ctx)).toEqual({
		baseUrl: "https://signin.example.com",
		token: "spantail_dat_signin",
	});
});

it("lets both environment variables take over together", () => {
	const { ctx, configDir } = createTestContext({
		env: {
			SPANTAIL_API_URL: "https://env.example.com",
			SPANTAIL_API_TOKEN: "spantail_pat_env",
		},
	});
	saveSignin(configDir, signin);

	expect(resolveConnection(ctx)).toEqual({
		baseUrl: "https://env.example.com",
		token: "spantail_pat_env",
	});
});

it("never sends the device's token to a server named by a lone variable", () => {
	const { ctx, configDir } = createTestContext({
		env: { SPANTAIL_API_URL: "https://env.example.com" },
	});
	saveSignin(configDir, signin);

	expect(resolveConnection(ctx)).toEqual({
		baseUrl: "https://signin.example.com",
		token: "spantail_dat_signin",
	});
});

it("returns null when the machine is not signed in", () => {
	const { ctx, configDir } = createTestContext();
	expect(resolveConnection(ctx)).toBeNull();
	writeFileSync(signinPath(configDir), "corrupt");
	expect(resolveConnection(ctx)).toBeNull();
});

it("resolves the config dir from the environment", () => {
	expect(resolveConfigDir({ SPANTAIL_CONFIG_DIR: "/tmp/x" })).toBe("/tmp/x");
	expect(resolveConfigDir({ XDG_CONFIG_HOME: "/tmp/xdg" })).toBe(
		path.join("/tmp/xdg", "spantail"),
	);
	expect(resolveConfigDir({})).toBe(
		path.join(os.homedir(), ".config", "spantail"),
	);
});

/** A fetch stub answering /me, stamped with the given server version header. */
function serverAt(version: string | null) {
	return (async () =>
		new Response(JSON.stringify({ id: "usr_1" }), {
			headers: version ? { "x-spantail-version": version } : {},
		})) as typeof fetch;
}

async function callMeTwice(fetchImpl: typeof fetch) {
	const { ctx, stderr } = createTestContext({ fetch: fetchImpl });
	const client = createClient(ctx, {
		baseUrl: "https://spantail.example.com",
		token: "spantail_pat",
	});
	await client.me();
	await client.me();
	return stderr.text();
}

it("warns once when the server is older than the CLI expects", async () => {
	const warning = await callMeTwice(serverAt("v0.1.0"));

	expect(warning).toBe(
		`spantail: server v0.1.0 is older than ${MIN_SERVER_VERSION}, the oldest version this CLI is tested against; some commands may fail\n`,
	);
});

it("stays silent for a server at or beyond the minimum", async () => {
	expect(await callMeTwice(serverAt(MIN_SERVER_VERSION))).toBe("");
	expect(await callMeTwice(serverAt("v9.9.9"))).toBe("");
});

it("stays silent when the server version is not a clean release tag", async () => {
	// `git describe` output from a clone, a fork, or a build without git history.
	expect(await callMeTwice(serverAt("v0.1.0-7-gabc"))).toBe("");
	expect(await callMeTwice(serverAt("unknown"))).toBe("");
	expect(await callMeTwice(serverAt(null))).toBe("");
});

/** The server attributes a work entry's source to this hint, so it must survive. */
async function clientHintFor(client?: "cli" | "mcp") {
	let sent: Record<string, string> = {};
	const fetchImpl = (async (_input: unknown, init?: RequestInit) => {
		sent = (init?.headers ?? {}) as Record<string, string>;
		return new Response("{}");
	}) as typeof fetch;
	const { ctx } = createTestContext({ fetch: fetchImpl });
	await createClient(ctx, {
		baseUrl: "https://spantail.example.com",
		token: "spantail_pat",
		client,
	}).me();
	return sent["x-spantail-client"];
}

it("tags requests as cli unless told otherwise", async () => {
	expect(await clientHintFor()).toBe("cli");
	expect(await clientHintFor("mcp")).toBe("mcp");
});
