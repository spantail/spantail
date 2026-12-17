import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	statSync,
	writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";

import { parse as parseToml } from "smol-toml";
import { expect, it } from "vitest";

import { runCli } from "../cli";
import { loadLastSend, saveLastSend } from "../hook/send-state";
import { loadSignin, saveSignin } from "../signin-credentials";
import {
	createTestContext,
	type FakeRoute,
	fakeApi,
	type TestContextOptions,
	workspaceFixture,
} from "../test-helpers";

const SERVER = "https://spantail.example.com";

// biome-ignore lint/suspicious/noExplicitAny: parsed TOML is walked freely in assertions.
type TomlTable = Record<string, any>;

function copySignin(from: string, to: string) {
	const signin = loadSignin(from);
	if (!signin) throw new Error("not signed in");
	saveSignin(to, signin);
}

/** A device with Claude Code and Codex installed and `spantail` on PATH. */
function machine(options: { claude?: boolean; codex?: boolean } = {}) {
	const home = mkdtempSync(path.join(os.tmpdir(), "spantail-home-"));
	if (options.claude !== false) mkdirSync(path.join(home, ".claude"));
	if (options.codex !== false) mkdirSync(path.join(home, ".codex"));
	const bin = path.join(home, "bin");
	mkdirSync(bin);
	writeFileSync(path.join(bin, "spantail"), "#!/bin/sh\n");
	chmodSync(path.join(bin, "spantail"), 0o755);
	const read = (file: string) => readFileSync(path.join(home, file), "utf8");
	return {
		home,
		spantail: path.join(bin, "spantail"),
		env: { PATH: bin },
		read,
		json: (file: string) => JSON.parse(read(file)),
	};
}

const approved: FakeRoute[] = [
	{
		method: "POST",
		path: "/connect",
		status: 201,
		body: {
			deviceCode: "spantail_dc_x",
			userCode: "BCDF-GHJK",
			verificationUri: `${SERVER}/connect`,
			verificationUriComplete: `${SERVER}/connect?code=BCDF-GHJK`,
			expiresIn: 600,
			interval: 5,
		},
	},
	{
		method: "POST",
		path: "/connect/token",
		once: true,
		body: { status: "pending" },
	},
	{
		method: "POST",
		path: "/connect/token",
		body: {
			status: "connected",
			ingestToken: "spantail_uit_new",
			apiToken: "spantail_dat_new",
			machineName: "ana-laptop",
			user: { id: "u1", name: "Ana" },
		},
	},
	{
		path: "/me",
		body: {
			user: { id: "u1", name: "Ana", email: "ana@example.com", isAdmin: false },
			memberships: [workspaceFixture("acme")],
		},
	},
];

function context(
	m: ReturnType<typeof machine>,
	routes: FakeRoute[],
	options: TestContextOptions = {},
) {
	const api = fakeApi(routes);
	const test = createTestContext({
		...options,
		env: { ...m.env, ...options.env },
		fetch: api.fetch,
	});
	test.ctx.homeDir = m.home;
	test.ctx.managedSettings = { claudeCode: [], codex: [] };
	test.ctx.sleep = async () => {};
	return { ...test, calls: api.calls };
}

it("signs in and leaves Claude Code and Codex ready to send", async () => {
	const m = machine();
	writeFileSync(
		path.join(m.home, ".codex", "config.toml"),
		'model = "gpt-6.2"\n\n[features]\njs_repl = false\n',
	);
	writeFileSync(
		path.join(m.home, ".codex", "hooks.json"),
		JSON.stringify({
			hooks: { Stop: [{ hooks: [{ type: "command", command: "other" }] }] },
		}),
	);
	const { ctx, stdout, calls, configDir } = context(m, approved);

	const code = await runCli(
		["signin", "--server", `${SERVER}/`, "--name", "ana-laptop"],
		ctx,
	);
	expect(code).toBe(0);
	expect(stdout.text()).toContain("BCDF-GHJK");
	expect(stdout.text()).toContain(
		"Signed in to https://spantail.example.com as Ana",
	);
	expect(calls[0]?.body).toEqual({ machineName: "ana-laptop" });

	// Both credentials stay with the CLI, in one file at mode 0600, with the
	// only workspace as the default.
	expect(loadSignin(configDir)).toEqual({
		baseUrl: SERVER,
		machineName: "ana-laptop",
		ingestToken: "spantail_uit_new",
		apiToken: "spantail_dat_new",
		defaultWorkspace: "acme",
	});
	// The CLI reads the account with the API token, never the ingest token.
	const me = calls.find((call) => call.url.pathname === "/api/v2/me");
	expect(me?.headers.authorization).toBe("Bearer spantail_dat_new");
	expect(statSync(path.join(configDir, "signin.json")).mode & 0o777).toBe(
		0o600,
	);

	const claude = m.json(".claude/settings.json");
	expect(claude.otelHeadersHelper).toBe(
		`${m.spantail} otel-headers --server ${SERVER}`,
	);
	expect(claude.env).toMatchObject({
		CLAUDE_CODE_ENABLE_TELEMETRY: "1",
		OTEL_LOGS_EXPORTER: "otlp",
		OTEL_METRICS_EXPORTER: "otlp",
		OTEL_EXPORTER_OTLP_ENDPOINT: `${SERVER}/api/otlp`,
	});
	expect(m.read(".claude/settings.json")).not.toContain("spantail_uit_new");
	expect(m.read(".claude/settings.json")).not.toContain("spantail_dat_new");

	const codexText = m.read(".codex/config.toml");
	expect(codexText).not.toContain("spantail_uit_new");
	expect(codexText).not.toContain("spantail_dat_new");
	expect(m.read(".codex/hooks.json")).not.toContain("spantail_dat_new");
	const codex = parseToml(codexText) as TomlTable;
	expect(codex.model).toBe("gpt-6.2");
	expect(codex.features).toEqual({ js_repl: false });
	expect(codex.otel).toEqual({
		headers_helper: `${m.spantail} otel-headers --server ${SERVER}`,
		exporter: {
			"otlp-http": {
				endpoint: `${SERVER}/api/otlp/v1/logs`,
				protocol: "json",
			},
		},
	});
	const hooks = m.json(".codex/hooks.json").hooks;
	expect(hooks.Stop).toHaveLength(2);
	expect(hooks.Stop[1].hooks[0].command).toBe(`${m.spantail} hook codex`);
	for (const event of ["SessionStart", "SubagentStop", "SessionEnd"]) {
		expect(hooks[event][0].hooks[0].command).toBe(`${m.spantail} hook codex`);
	}
});

it("presents the current token when signing in again, and rewrites its own settings", async () => {
	const m = machine({ codex: false });
	const first = context(m, approved);
	await runCli(
		["signin", "--server", SERVER, "--name", "ana-laptop"],
		first.ctx,
	);

	const again = context(m, approved);
	copySignin(first.configDir, again.configDir);
	expect(await runCli(["signin", "--name", "ana-laptop"], again.ctx)).toBe(0);
	expect(again.calls[0]?.body).toEqual({
		machineName: "ana-laptop",
		currentToken: "spantail_uit_new",
	});
	expect(again.stdout.text()).not.toContain("Codex: wrote");
});

it("stops before signing in when the environment configures OpenTelemetry", async () => {
	const m = machine();
	const { ctx, stderr, calls } = context(m, approved, {
		env: { OTEL_EXPORTER_OTLP_ENDPOINT: "https://collector.example.com" },
	});
	expect(await runCli(["signin", "--server", SERVER], ctx)).toBe(1);
	expect(stderr.text()).toContain("OTEL_EXPORTER_OTLP_ENDPOINT");
	expect(stderr.text()).toContain("collector");
	expect(calls).toHaveLength(0);
	expect(existsSync(path.join(m.home, ".claude", "settings.json"))).toBe(false);
});

it("stops when managed settings configure OpenTelemetry", async () => {
	const m = machine();
	const managed = path.join(m.home, "managed.toml");
	writeFileSync(managed, '[otel]\nenvironment = "prod"\n');
	const { ctx, stderr, calls } = context(m, approved);
	ctx.managedSettings = { claudeCode: [], codex: [managed] };
	expect(await runCli(["signin", "--server", SERVER], ctx)).toBe(1);
	expect(stderr.text()).toContain("administrator");
	expect(stderr.text()).toContain("--no-codex");
	expect(calls).toHaveLength(0);
});

it("replaces the user's own OpenTelemetry settings only once confirmed", async () => {
	const m = machine();
	writeFileSync(
		path.join(m.home, ".claude", "settings.json"),
		JSON.stringify({
			model: "opus",
			env: { OTEL_LOGS_EXPORTER: "console", OTHER: "1" },
		}),
	);
	writeFileSync(
		path.join(m.home, ".codex", "config.toml"),
		'model = "x"\n\n[otel]\nenvironment = "dev"\nexporter = "none"\n\n[features]\njs_repl = false\n',
	);

	const refused = context(m, approved, { answers: ["n"] });
	expect(await runCli(["signin", "--server", SERVER], refused.ctx)).toBe(1);
	expect(refused.calls).toHaveLength(0);

	const nonInteractive = context(m, approved, { interactive: false });
	expect(await runCli(["signin", "--server", SERVER], nonInteractive.ctx)).toBe(
		1,
	);
	expect(nonInteractive.stderr.text()).toContain("--replace-otel");

	const confirmed = context(m, approved, { answers: ["y", "y"] });
	expect(await runCli(["signin", "--server", SERVER], confirmed.ctx)).toBe(0);
	const claude = m.json(".claude/settings.json");
	expect(claude.model).toBe("opus");
	expect(claude.env.OTHER).toBe("1");
	expect(claude.env.OTEL_LOGS_EXPORTER).toBe("otlp");
	const codex = parseToml(m.read(".codex/config.toml")) as TomlTable;
	expect(codex.otel.environment).toBeUndefined();
	expect(codex.features).toEqual({ js_repl: false });
	expect(codex.model).toBe("x");
});

it("signs out: revokes the token and removes only what signing in wrote", async () => {
	const m = machine();
	writeFileSync(
		path.join(m.home, ".claude", "settings.json"),
		JSON.stringify({ model: "opus", env: { OTHER: "1" } }),
	);
	writeFileSync(path.join(m.home, ".codex", "config.toml"), 'model = "x"\n');
	const signedIn = context(m, approved);
	await runCli(["signin", "--server", SERVER], signedIn.ctx);

	const out = context(m, [
		{
			method: "DELETE",
			path: "/connection",
			status: 204,
			body: null,
		},
	]);
	copySignin(signedIn.configDir, out.configDir);
	expect(await runCli(["signout"], out.ctx)).toBe(0);
	expect(out.calls[0]?.method).toBe("DELETE");
	expect(out.calls[0]?.headers.authorization).toBe("Bearer spantail_uit_new");
	expect(loadSignin(out.configDir)).toBeNull();
	expect(m.json(".claude/settings.json")).toEqual({
		model: "opus",
		env: { OTHER: "1" },
	});
	expect(m.read(".codex/config.toml")).toBe('model = "x"\n');
	expect(m.json(".codex/hooks.json").hooks).toEqual({});
});

it("signs out of settings that still point at the pre-v2.0.0 OTLP path", async () => {
	const m = machine({ codex: false });
	const signedIn = context(m, approved);
	await runCli(["signin", "--server", SERVER], signedIn.ctx);
	// A device signed in during V2 development sent OTLP under /api/v2.
	const file = path.join(m.home, ".claude", "settings.json");
	const settings = m.json(".claude/settings.json");
	settings.env.OTEL_EXPORTER_OTLP_ENDPOINT = `${SERVER}/api/otlp`;
	writeFileSync(file, JSON.stringify(settings));

	const out = context(m, [
		{ method: "DELETE", path: "/connection", status: 204, body: null },
	]);
	copySignin(signedIn.configDir, out.configDir);
	expect(await runCli(["signout"], out.ctx)).toBe(0);
	expect(m.json(".claude/settings.json").env).toBeUndefined();
});

it("keeps the user's own Codex hook commands that share a group with ours", async () => {
	const m = machine();
	const signedIn = context(m, approved);
	await runCli(["signin", "--server", SERVER], signedIn.ctx);
	// The user adds their own command to the group signing in wrote.
	const file = path.join(m.home, ".codex", "hooks.json");
	const config = m.json(".codex/hooks.json");
	const ours = config.hooks.Stop.at(-1);
	ours.hooks.push({ type: "command", command: "notify-me" });
	writeFileSync(file, JSON.stringify(config));

	// Signing in again replaces our command and keeps theirs.
	const again = context(m, approved);
	copySignin(signedIn.configDir, again.configDir);
	await runCli(["signin"], again.ctx);
	const commands = (event: string) =>
		m
			.json(".codex/hooks.json")
			.hooks[event].flatMap((g: { hooks: { command: string }[] }) =>
				g.hooks.map((h) => h.command),
			);
	expect(commands("Stop")).toContain("notify-me");
	expect(
		commands("Stop").filter((c: string) => c.endsWith(" hook codex")),
	).toHaveLength(1);

	// Signing out removes only our command.
	const out = context(m, [
		{
			method: "DELETE",
			path: "/connection",
			status: 204,
			body: null,
		},
	]);
	copySignin(again.configDir, out.configDir);
	expect(await runCli(["signout"], out.ctx)).toBe(0);
	expect(commands("Stop")).toContain("notify-me");
	expect(Object.keys(m.json(".codex/hooks.json").hooks)).toEqual(["Stop"]);
});

it("reports the sign-in and each agent's settings", async () => {
	const m = machine({ codex: false });
	const signedIn = context(m, approved);
	await runCli(["signin", "--server", SERVER], signedIn.ctx);

	const me = approved.find((route) => route.path === "/me");
	if (!me) throw new Error("no /me route");
	const status = context(m, [
		{
			path: "/connection",
			body: { user: { id: "u1", name: "Ana" }, machineName: "ana-laptop" },
		},
		me,
	]);
	copySignin(signedIn.configDir, status.configDir);
	expect(await runCli(["status"], status.ctx)).toBe(0);
	expect(status.stdout.text()).toContain(`Sign-in: ${SERVER} as Ana`);
	expect(status.stdout.text()).toContain("User: Ana <ana@example.com>");
	expect(status.stdout.text()).toContain("Default workspace: acme");
	const [connection, account] = status.calls;
	expect(connection?.headers.authorization).toBe("Bearer spantail_uit_new");
	expect(account?.headers.authorization).toBe("Bearer spantail_dat_new");
	expect(status.stdout.text()).toContain("Claude Code: sends to Spantail");
	expect(status.stdout.text()).toContain("Codex: not installed");

	const revoked = context(m, [
		{
			path: "/connection",
			status: 401,
			body: {
				error: { code: "unauthorized", message: "Invalid ingest token" },
			},
		},
	]);
	copySignin(signedIn.configDir, revoked.configDir);
	expect(await runCli(["status"], revoked.ctx)).toBe(1);
	expect(revoked.stdout.text()).toContain("not signed in");
});

it("prints the header only for the server the device is signed in to", async () => {
	const m = machine();
	const { ctx, stdout, configDir } = context(m, []);
	const helper = ["otel-headers", "--server", SERVER];
	expect(await runCli(helper, ctx)).toBe(1);
	saveSignin(configDir, {
		baseUrl: SERVER,
		ingestToken: "spantail_uit_abc",
		apiToken: "spantail_dat_abc",
		machineName: "m",
	});
	// A helper left behind for another server gets nothing.
	expect(
		await runCli(
			["otel-headers", "--server", "https://other.example.com"],
			ctx,
		),
	).toBe(1);
	expect(await runCli(["otel-headers"], ctx)).toBe(1);
	expect(stdout.text()).toBe("");
	expect(await runCli(helper, ctx)).toBe(0);
	expect(JSON.parse(stdout.text())).toEqual({
		Authorization: "Bearer spantail_uit_abc",
	});
});

it("sets the default workspace the user names, among several", async () => {
	const m = machine({ codex: false });
	const routes = approved.map((route) =>
		route.path === "/me"
			? {
					...route,
					body: {
						user: { id: "u1", name: "Ana", email: "ana@example.com" },
						memberships: [workspaceFixture("acme"), workspaceFixture("beta")],
					},
				}
			: route,
	);
	const named = context(m, routes, { interactive: false });
	expect(
		await runCli(
			["signin", "--server", SERVER, "--workspace", "beta"],
			named.ctx,
		),
	).toBe(0);
	expect(loadSignin(named.configDir)?.defaultWorkspace).toBe("beta");

	// Non-interactive and unnamed: signed in, with no default.
	const unnamed = context(m, routes, { interactive: false });
	expect(await runCli(["signin", "--server", SERVER], unnamed.ctx)).toBe(0);
	expect(loadSignin(unnamed.configDir)?.apiToken).toBe("spantail_dat_new");
	expect(loadSignin(unnamed.configDir)?.defaultWorkspace).toBeUndefined();
});

const revoke: FakeRoute[] = [
	{ method: "DELETE", path: "/connection", status: 204, body: null },
];

it("sets up Claude Code's hooks once, and signing out leaves the user's own as they were", async () => {
	const m = machine({ codex: false });
	const file = path.join(m.home, ".claude", "settings.json");
	const own = {
		model: "opus",
		hooks: {
			Stop: [
				{ hooks: [{ type: "command", command: "say done" }] },
				// The user's own wrapper around our command is theirs.
				{ hooks: [{ type: "command", command: "spantail hook codex; true" }] },
			],
			PreToolUse: [
				{ matcher: "Bash", hooks: [{ type: "command", command: "guard" }] },
			],
			Notification: [],
		},
	};
	writeFileSync(file, JSON.stringify(own));

	const first = context(m, approved);
	expect(await runCli(["signin", "--server", SERVER], first.ctx)).toBe(0);
	const command = `${m.spantail} hook claude-code`;
	const expected = {
		...own.hooks,
		Stop: [
			...own.hooks.Stop,
			{ hooks: [{ type: "command", command, async: true }] },
		],
		SessionEnd: [{ hooks: [{ type: "command", command, timeout: 10 }] }],
	};
	expect(m.json(".claude/settings.json").hooks).toEqual(expected);

	const again = context(m, approved);
	copySignin(first.configDir, again.configDir);
	expect(await runCli(["signin"], again.ctx)).toBe(0);
	expect(m.json(".claude/settings.json").hooks).toEqual(expected);

	const out = context(m, revoke);
	copySignin(again.configDir, out.configDir);
	expect(await runCli(["signout"], out.ctx)).toBe(0);
	expect(m.json(".claude/settings.json")).toEqual(own);
});

it("removes its hooks even after the user replaced the OpenTelemetry settings", async () => {
	const m = machine({ codex: false });
	const signedIn = context(m, approved);
	await runCli(["signin", "--server", SERVER], signedIn.ctx);
	const settings = m.json(".claude/settings.json");
	settings.otelHeadersHelper = "my-helper";
	writeFileSync(
		path.join(m.home, ".claude", "settings.json"),
		JSON.stringify(settings),
	);
	const out = context(m, revoke);
	expect(await runCli(["signout"], out.ctx)).toBe(0);
	const left = m.json(".claude/settings.json");
	expect(left.hooks).toBeUndefined();
	expect(left.otelHeadersHelper).toBe("my-helper");
});

it("leaves Claude Code's settings untouched with --no-claude-code", async () => {
	const m = machine();
	const { ctx } = context(m, approved);
	await runCli(["signin", "--server", SERVER, "--no-claude-code"], ctx);
	expect(existsSync(path.join(m.home, ".claude", "settings.json"))).toBe(false);
});

it.each([
	[".claude/settings.json", "{ broken"],
	[".claude/settings.json", JSON.stringify({ hooks: ["mine"] })],
	[".claude/settings.json", JSON.stringify({ hooks: { Stop: "mine" } })],
	[".codex/hooks.json", "{ broken"],
	[".codex/hooks.json", JSON.stringify({ hooks: { Stop: "mine" } })],
])(
	"stops before signing in when %s cannot take the hooks: %s",
	async (name, text) => {
		const m = machine();
		writeFileSync(path.join(m.home, name), text);
		const { ctx, stderr, calls, configDir } = context(m, approved);
		expect(await runCli(["signin", "--server", SERVER], ctx)).toBe(1);
		expect(stderr.text()).toContain(path.join(m.home, name));
		expect(calls).toHaveLength(0);
		expect(loadSignin(configDir)).toBeNull();
		expect(m.read(name)).toBe(text);
	},
);

it("shows whether the hooks are set up, turned off, and how the last send went", async () => {
	const m = machine();
	const signedIn = context(m, approved);
	await runCli(["signin", "--server", SERVER], signedIn.ctx);
	const routes: FakeRoute[] = [
		{
			path: "/connection",
			body: { user: { id: "u1", name: "Ana" }, machineName: "ana-laptop" },
		},
		...approved,
	];
	const managed = path.join(m.home, "managed-settings.json");
	const status = async () => {
		const { ctx, stdout } = context(m, routes);
		ctx.configDir = signedIn.configDir;
		ctx.managedSettings = { claudeCode: [managed], codex: [] };
		expect(await runCli(["status"], ctx)).toBe(0);
		const [claude = "", codex = ""] =
			stdout.text().split("Claude Code: ")[1]?.split("Codex: ") ?? [];
		return { claude, codex };
	};

	const fresh = await status();
	expect(fresh.claude).toContain("Hooks: set up\n");
	expect(fresh.claude).toContain("Last send: none since signing in");
	expect(fresh.codex).toContain("Hooks: set up (Codex runs them once");

	const signin = loadSignin(signedIn.configDir);
	if (!signin) throw new Error("not signed in");
	const at = "2026-12-17T01:02:03.000Z";
	saveLastSend(signedIn.configDir, signin, "claude-code", { at });
	saveLastSend(signedIn.configDir, signin, "codex", {
		at,
		error: "could not reach the server",
	});
	const sent = await status();
	expect(sent.claude).toContain(`Last send: succeeded at ${at}`);
	expect(sent.codex).toContain(
		`Last send: failed at ${at}: could not reach the server`,
	);

	writeFileSync(managed, JSON.stringify({ allowManagedHooksOnly: true }));
	expect((await status()).claude).toContain(
		`turned off by allowManagedHooksOnly in ${managed}`,
	);
	writeFileSync(managed, "{}");
	writeFileSync(
		path.join(m.home, ".claude", "settings.json"),
		JSON.stringify({
			...m.json(".claude/settings.json"),
			hooks: { Stop: [] },
		}),
	);
	expect((await status()).claude).toContain("Hooks: missing (sign in again)");

	// Signing in again forgets the earlier sign-in's results.
	const again = context(m, approved);
	again.ctx.configDir = signedIn.configDir;
	expect(await runCli(["signin"], again.ctx)).toBe(0);
	expect(loadLastSend(signedIn.configDir, signin, "codex")).toBeNull();
});

it("warns when a setting keeps Claude Code from running the hooks", async () => {
	const m = machine({ codex: false });
	writeFileSync(
		path.join(m.home, ".claude", "settings.json"),
		JSON.stringify({ disableAllHooks: true }),
	);
	const { ctx, stderr } = context(m, approved);
	expect(await runCli(["signin", "--server", SERVER], ctx)).toBe(0);
	expect(stderr.text()).toContain("disableAllHooks");
	expect(m.json(".claude/settings.json").disableAllHooks).toBe(true);
});
