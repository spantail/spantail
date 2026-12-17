import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import { parseArgs } from "node:util";
import {
	AGENT_LABELS,
	type AgentProduct,
	type AgentSetup,
	checkHooks,
	claudeDir,
	claudeSettingsPath,
	codexConfigPath,
	codexDir,
	detectClaudeOtel,
	detectCodexOtel,
	type ExistingOtel,
	hasHooks,
	hooksTurnedOffBy,
	removeClaudeSettings,
	removeCodexConfig,
	removeCodexHooks,
	resolveSpantailCommand,
	writeClaudeSettings,
	writeCodexConfig,
	writeCodexHooks,
} from "../agent-settings";
import { createClient } from "../client";
import type { CliContext } from "../context";
import { CliError, UsageError } from "../errors";
import { clearSendState, loadLastSend } from "../hook/send-state";
import {
	deleteSignin,
	loadSignin,
	type Signin,
	saveSignin,
	signinPath,
} from "../signin-credentials";
import { isNewerVersion, type WorkspaceWithRole } from "../web/core";
import { type Me, SpantailApiError } from "../web/sdk";

/** The first Codex release that runs a header helper from user settings. */
const MIN_CODEX_VERSION = "0.174.0";

const FAN_OUT_HINT =
	"To send to Spantail as well, add it as a second destination in the collector that receives this telemetry (see “Send a copy from your own collector” in the Capturing agent activity guide).";

const SIGNIN_USAGE = `Usage: spantail signin [options]

Signs this device in to Spantail. Shows a code, and you allow the
sign-in in the browser; that gives the device two credentials, kept in one
file readable only by you:
  - an ingest token, which the Claude Code and Codex sessions you run here
    send their activity with. Signing in writes the OpenTelemetry settings
    and the hooks into each agent's user settings; the agents get the
    authorization header from this CLI, so the token is never written there.
  - an API token, which this CLI's other commands and \`spantail mcp\` use
    to read and write as you. It never goes to the agents.
Both are listed as one device under Settings → Devices & apps and revoked
together. Signing in again replaces the device's earlier sign-in.

Options:
  --server <url>     Instance URL, e.g. https://spantail.example.com
  --name <name>      The device's name on the signed-in devices list
                     (default: its host name)
  --workspace <slug> Default workspace for commands that need one (asked
                     interactively when you belong to several)
  --replace-otel     Replace OpenTelemetry settings you added to your own
                     agent settings (asked interactively otherwise)
  --no-claude-code   Leave Claude Code's settings untouched
  --no-codex         Leave Codex's settings untouched
  -h, --help         Show this help
`;

const SIGNOUT_USAGE = `Usage: spantail signout

Signs this device out: revokes its sign-in (both its ingest token and its API
token) and removes what \`spantail signin\` wrote, the agents' settings
included. Sessions already sent are kept.
`;

const STATUS_USAGE = `Usage: spantail status

Shows whether this device is signed in, as whom, its workspaces and default
workspace, and for each agent whether its settings send to Spantail, whether
its hooks are set up, and whether what they last sent arrived. Exits non-zero
when the device is not signed in.
`;

const sleepFor = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

function resolveServer(
	ctx: CliContext,
	flag: string | undefined,
	previous: Signin | null,
): string | undefined {
	if (flag) return flag;
	if (previous) return previous.baseUrl;
	return ctx.env.SPANTAIL_API_URL;
}

export function normalizeServerUrl(input: string): string {
	const trimmed = input.trim().replace(/\/+$/, "");
	let url: URL;
	try {
		url = new URL(trimmed);
	} catch {
		throw new CliError(`invalid server URL "${input}"`);
	}
	if (url.protocol !== "http:" && url.protocol !== "https:") {
		throw new CliError(`invalid server URL "${input}"; must be http(s)`);
	}
	return trimmed;
}

/**
 * The default workspace: the flag (checked against the memberships), the
 * only membership, or the user's pick when interactive.
 */
async function pickDefaultWorkspace(
	ctx: CliContext,
	flag: string | undefined,
	memberships: WorkspaceWithRole[],
): Promise<string | undefined> {
	if (flag) {
		if (!memberships.some((ws) => ws.slug === flag)) {
			const available = memberships.map((ws) => ws.slug).join(", ") || "none";
			throw new CliError(
				`you are not a member of workspace "${flag}" (available: ${available})`,
			);
		}
		return flag;
	}
	if (memberships.length === 0) {
		ctx.stderr.write("warning: you are not a member of any workspace yet\n");
		return undefined;
	}
	if (memberships.length === 1) return memberships[0]?.slug;
	if (!ctx.prompter.interactive) return undefined;

	ctx.stderr.write("Workspaces:\n");
	memberships.forEach((ws, index) => {
		ctx.stderr.write(`  ${index + 1}. ${ws.slug} — ${ws.name}\n`);
	});
	const answer = await ctx.prompter.ask(
		`Default workspace [1-${memberships.length}, empty to skip]: `,
	);
	if (!answer) return undefined;
	const index = Number(answer);
	const picked = Number.isInteger(index)
		? memberships[index - 1]
		: memberships.find((ws) => ws.slug === answer);
	if (!picked) throw new CliError(`invalid workspace selection "${answer}"`);
	return picked.slug;
}

function isInstalled(ctx: CliContext, agent: AgentProduct): boolean {
	return existsSync(agent === "claude-code" ? claudeDir(ctx) : codexDir(ctx));
}

/** The agents installed on this device, minus those the user left out. */
function agentsToSetUp(
	ctx: CliContext,
	skip: Record<AgentProduct, boolean>,
): AgentProduct[] {
	return (["claude-code", "codex"] as const).filter(
		(agent) => isInstalled(ctx, agent) && !skip[agent],
	);
}

function detect(ctx: CliContext, agent: AgentProduct): ExistingOtel {
	return agent === "claude-code" ? detectClaudeOtel(ctx) : detectCodexOtel(ctx);
}

/**
 * Settles each agent's existing OpenTelemetry settings before a token is
 * issued: managed or launch-time settings stop signing in; the user's own
 * are replaced only once they confirm. Returns the agents to replace.
 */
async function checkExistingOtel(
	ctx: CliContext,
	agents: AgentProduct[],
	replaceFlag: boolean,
): Promise<Set<AgentProduct>> {
	const replace = new Set<AgentProduct>();
	for (const agent of agents) {
		const found = detect(ctx, agent);
		const label = AGENT_LABELS[agent];
		const skipHint = `Pass --no-${agent} to sign in for the other agents only.`;
		if (found.kind === "managed") {
			throw new CliError(
				`${label} already sends OpenTelemetry as set in ${found.where}, which your administrator manages and which overrides your settings. ${FAN_OUT_HINT} ${skipHint}`,
			);
		}
		if (found.kind === "environment") {
			throw new CliError(
				`${label}'s OpenTelemetry is set by environment variables (${found.names.join(", ")}), which override your settings. ${FAN_OUT_HINT} ${skipHint}`,
			);
		}
		if (found.kind !== "user") continue;
		if (!replaceFlag) {
			if (!ctx.prompter.interactive) {
				throw new CliError(
					`${label} already sends OpenTelemetry as set in ${found.where}. Pass --replace-otel to replace it with Spantail's settings, or send a copy from your collector instead. ${skipHint}`,
				);
			}
			ctx.stderr.write(
				`${label} already sends OpenTelemetry as set in ${found.where}.\nAn agent sends to one destination, so Spantail's settings would replace it. ${FAN_OUT_HINT}\n`,
			);
			const answer = (
				await ctx.prompter.ask(`Replace ${label}'s settings? [y/N] `)
			).toLowerCase();
			if (answer !== "y" && answer !== "yes") {
				throw new CliError(`left ${label}'s settings unchanged; ${skipHint}`);
			}
		}
		replace.add(agent);
	}
	return replace;
}

/** The installed Codex version, when the `codex` command reports one. */
function codexVersion(ctx: CliContext): string | null {
	try {
		const out = execFileSync("codex", ["--version"], {
			env: ctx.env as NodeJS.ProcessEnv,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
			timeout: 5000,
		});
		return /(\d+\.\d+\.\d+)/.exec(out)?.[1] ?? null;
	} catch {
		return null;
	}
}

function warnIfHooksAreOff(ctx: CliContext, agent: AgentProduct): void {
	const setting = hooksTurnedOffBy(ctx, agent);
	if (!setting) return;
	ctx.stderr.write(
		`warning: ${AGENT_LABELS[agent]} does not run the hooks because of ${setting}; its sessions arrive without their title and branch, and what OpenTelemetry loses is not filled in\n`,
	);
}

async function waitForApproval(
	ctx: CliContext,
	baseUrl: string,
	machineName: string,
	currentToken: string | undefined,
): Promise<{ ingestToken: string; apiToken: string; userName: string }> {
	const client = createClient(ctx, { baseUrl, token: "" });
	const start = await client.startConnect({
		machineName,
		...(currentToken ? { currentToken } : {}),
	});
	ctx.stdout.write(
		`To sign in, open this page in a browser and allow this device (code ${start.userCode}):\n  ${start.verificationUriComplete}\n\nAllow it only if the page shows the same code. Waiting for you to allow it…\n`,
	);
	const sleep = ctx.sleep ?? sleepFor;
	const deadline = Date.now() + start.expiresIn * 1000;
	while (Date.now() < deadline) {
		await sleep(start.interval * 1000);
		try {
			const result = await client.pollConnect({ deviceCode: start.deviceCode });
			if (result.status === "connected") {
				return {
					ingestToken: result.ingestToken,
					apiToken: result.apiToken,
					userName: result.user.name,
				};
			}
		} catch (error) {
			if (error instanceof SpantailApiError && error.status === 403) {
				throw new CliError("the sign-in was denied");
			}
			if (error instanceof SpantailApiError && error.status === 404) {
				break;
			}
			throw error;
		}
	}
	throw new CliError(
		"the sign-in request expired; run `spantail signin` again",
	);
}

export async function signinCommand(
	args: string[],
	ctx: CliContext,
): Promise<number> {
	const { values } = parseArgs({
		args,
		options: {
			server: { type: "string" },
			name: { type: "string" },
			workspace: { type: "string" },
			"replace-otel": { type: "boolean" },
			"no-claude-code": { type: "boolean" },
			"no-codex": { type: "boolean" },
			help: { type: "boolean", short: "h" },
		},
	});
	if (values.help) {
		ctx.stdout.write(SIGNIN_USAGE);
		return 0;
	}

	const previous = loadSignin(ctx.configDir);
	let server = resolveServer(ctx, values.server, previous);
	if (!server) {
		if (!ctx.prompter.interactive) {
			throw new UsageError(
				"stdin is not a terminal; pass --server for a non-interactive sign-in",
			);
		}
		server = await ctx.prompter.ask("Server URL: ");
	}
	const baseUrl = normalizeServerUrl(server);
	const machineName = (values.name ?? os.hostname()).trim().slice(0, 100);
	if (!machineName) throw new UsageError("--name must not be empty");

	const agents = agentsToSetUp(ctx, {
		"claude-code": values["no-claude-code"] === true,
		codex: values["no-codex"] === true,
	});
	const setup: AgentSetup = { baseUrl, spantail: resolveSpantailCommand(ctx) };
	const replace = await checkExistingOtel(
		ctx,
		agents,
		values["replace-otel"] === true,
	);

	for (const agent of agents) checkHooks(ctx, agent, setup);

	const { ingestToken, apiToken, userName } = await waitForApproval(
		ctx,
		baseUrl,
		machineName,
		previous?.baseUrl === baseUrl ? previous.ingestToken : undefined,
	);
	// Saved before anything else can fail: the device exists on the server
	// now, so its credentials must not be lost.
	const signin: Signin = { baseUrl, machineName, ingestToken, apiToken };
	saveSignin(ctx.configDir, signin);
	clearSendState(ctx.configDir);
	ctx.stdout.write(
		`\nSigned in to ${baseUrl} as ${userName} (device: ${machineName}).\n`,
	);

	const me = await createClient(ctx, { baseUrl, token: apiToken }).me();
	const defaultWorkspace = await pickDefaultWorkspace(
		ctx,
		values.workspace,
		me.memberships,
	);
	if (defaultWorkspace) {
		saveSignin(ctx.configDir, { ...signin, defaultWorkspace });
		ctx.stdout.write(`Default workspace: ${defaultWorkspace}\n`);
	} else {
		ctx.stdout.write(
			"No default workspace set; pass --workspace to commands that need one.\n",
		);
	}

	for (const agent of agents) {
		if (agent === "claude-code") {
			const file = writeClaudeSettings(ctx, setup, replace.has(agent));
			ctx.stdout.write(`Claude Code: wrote ${file}\n`);
			warnIfHooksAreOff(ctx, agent);
			continue;
		}
		const config = writeCodexConfig(ctx, setup, replace.has(agent));
		const hooks = writeCodexHooks(ctx, setup);
		ctx.stdout.write(`Codex: wrote ${config} and ${hooks}\n`);
		ctx.stdout.write(
			"  Codex asks you to review new hooks: run /hooks in Codex once and trust Spantail's.\n",
		);
		warnIfHooksAreOff(ctx, agent);
		const version = codexVersion(ctx);
		if (version && isNewerVersion(`v${MIN_CODEX_VERSION}`, `v${version}`)) {
			ctx.stderr.write(
				`warning: Codex ${version} cannot run the header helper; update Codex to ${MIN_CODEX_VERSION} or later, or its activity is not sent\n`,
			);
		}
	}
	if (agents.length === 0) {
		ctx.stdout.write(
			"No agent settings were written: neither Claude Code nor Codex was found. Sign in again after installing one.\n",
		);
	} else {
		ctx.stdout.write(
			"Restart running agent sessions and agent apps for the settings to take effect.\n",
		);
	}
	return 0;
}

export async function signoutCommand(
	args: string[],
	ctx: CliContext,
): Promise<number> {
	const { values } = parseArgs({
		args,
		options: { help: { type: "boolean", short: "h" } },
	});
	if (values.help) {
		ctx.stdout.write(SIGNOUT_USAGE);
		return 0;
	}

	const signin = loadSignin(ctx.configDir);
	if (signin) {
		const client = createClient(ctx, {
			baseUrl: signin.baseUrl,
			token: signin.ingestToken,
		});
		try {
			// Revokes the device: its ingest token and its API token at once.
			await client.revokeIngestConnection();
			ctx.stdout.write(`Revoked this device's sign-in on ${signin.baseUrl}.\n`);
		} catch (error) {
			// Already revoked: nothing left to stop.
			if (!(error instanceof SpantailApiError && error.status === 401)) {
				ctx.stderr.write(
					`warning: could not revoke the sign-in (${error instanceof Error ? error.message : String(error)}); revoke "${signin.machineName}" under Settings → Devices & apps\n`,
				);
			}
		}
	}
	const removed = [
		removeClaudeSettings(ctx) && claudeSettingsPath(ctx),
		removeCodexConfig(ctx) && codexConfigPath(ctx),
		removeCodexHooks(ctx) && "Codex hooks",
	].filter(Boolean);
	for (const what of removed)
		ctx.stdout.write(`Removed Spantail's settings from ${what}\n`);
	const signedOut = deleteSignin(ctx.configDir);
	clearSendState(ctx.configDir);
	if (signedOut) {
		ctx.stdout.write(`Removed ${signinPath(ctx.configDir)}\n`);
	} else if (!signin) {
		ctx.stdout.write("This device is not signed in.\n");
	}
	return 0;
}

function describeAgent(ctx: CliContext, agent: AgentProduct): string {
	if (!isInstalled(ctx, agent)) return "not installed";
	const found = detect(ctx, agent);
	switch (found.kind) {
		case "ours":
			return "sends to Spantail";
		case "none":
			return "not set up (sign in again)";
		case "user":
			return `sends elsewhere (${found.where})`;
		case "managed":
			return `sends elsewhere (managed: ${found.where})`;
		case "environment":
			return `sends elsewhere (environment: ${found.names.join(", ")})`;
	}
}

function describeHooks(ctx: CliContext, agent: AgentProduct): string {
	if (!hasHooks(ctx, agent)) return "missing (sign in again)";
	const setting = hooksTurnedOffBy(ctx, agent);
	if (setting) return `set up, but turned off by ${setting}`;
	return agent === "codex"
		? "set up (Codex runs them once you trust them with /hooks)"
		: "set up";
}

function describeLastSend(
	ctx: CliContext,
	signin: Signin,
	agent: AgentProduct,
): string {
	const last = loadLastSend(ctx.configDir, signin, agent);
	if (!last) return "none since signing in";
	return last.error === undefined
		? `succeeded at ${last.at}`
		: `failed at ${last.at}: ${last.error}`;
}

/** What the device's API token acts as: the user, workspaces, default. */
function describeAccount(ctx: CliContext, signin: Signin, me: Me): void {
	ctx.stdout.write(
		`User: ${me.user.name} <${me.user.email}>${me.user.isAdmin ? " (instance admin)" : ""}\n`,
	);
	ctx.stdout.write(
		`Workspaces: ${
			me.memberships.length
				? me.memberships.map((ws) => `${ws.slug} (${ws.role})`).join(", ")
				: "none"
		}\n`,
	);
	if (signin.defaultWorkspace) {
		const known = me.memberships.some(
			(ws) => ws.slug === signin.defaultWorkspace,
		);
		ctx.stdout.write(
			`Default workspace: ${signin.defaultWorkspace}${known ? "" : " (warning: not in your memberships)"}\n`,
		);
	}
}

export async function statusCommand(
	args: string[],
	ctx: CliContext,
): Promise<number> {
	const { values } = parseArgs({
		args,
		options: { help: { type: "boolean", short: "h" } },
	});
	if (values.help) {
		ctx.stdout.write(STATUS_USAGE);
		return 0;
	}

	const signin = loadSignin(ctx.configDir);
	let signedIn = false;
	if (!signin) {
		ctx.stdout.write(
			"Sign-in: not signed in — run `spantail signin` so this device's agents send their activity\n",
		);
	} else {
		try {
			const connection = await createClient(ctx, {
				baseUrl: signin.baseUrl,
				token: signin.ingestToken,
			}).getIngestConnection();
			signedIn = true;
			ctx.stdout.write(
				`Sign-in: ${signin.baseUrl} as ${connection.user.name} (device: ${connection.machineName})\n`,
			);
			describeAccount(
				ctx,
				signin,
				await createClient(ctx, {
					baseUrl: signin.baseUrl,
					token: signin.apiToken,
				}).me(),
			);
		} catch (error) {
			if (!(error instanceof SpantailApiError && error.status === 401)) {
				throw error;
			}
			ctx.stdout.write(
				`Sign-in: not signed in — the sign-in for ${signin.baseUrl} was revoked; run \`spantail signin\` again\n`,
			);
		}
	}
	for (const agent of ["claude-code", "codex"] as const) {
		ctx.stdout.write(`${AGENT_LABELS[agent]}: ${describeAgent(ctx, agent)}\n`);
		if (!isInstalled(ctx, agent)) continue;
		ctx.stdout.write(`  Hooks: ${describeHooks(ctx, agent)}\n`);
		if (signin) {
			ctx.stdout.write(
				`  Last send: ${describeLastSend(ctx, signin, agent)}\n`,
			);
		}
	}
	return signedIn ? 0 : 1;
}
