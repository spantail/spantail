import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import { parseArgs } from "node:util";

import { isNewerVersion } from "@spantail/core";
import { SpantailApiError } from "@spantail/sdk";

import {
	AGENT_LABELS,
	type AgentProduct,
	type AgentSetup,
	claudeDir,
	claudeSettingsPath,
	codexConfigPath,
	codexDir,
	detectClaudeOtel,
	detectCodexOtel,
	type ExistingOtel,
	hasCodexHooks,
	removeClaudeSettings,
	removeCodexConfig,
	removeCodexHooks,
	resolveSpantailCommand,
	writeClaudeSettings,
	writeCodexConfig,
	writeCodexHooks,
} from "../agent-settings";
import { createClient } from "../client";
import { loadConfig } from "../config";
import type { CliContext } from "../context";
import { CliError, UsageError } from "../errors";
import {
	deleteSignin,
	loadSignin,
	type Signin,
	saveSignin,
	signinPath,
} from "../signin-credentials";
import { normalizeServerUrl } from "./auth";

/** The first Codex release that runs a header helper from user settings. */
const MIN_CODEX_VERSION = "0.174.0";

const FAN_OUT_HINT =
	"To send to Spantail as well, add it as a second destination in the collector that receives this telemetry (see “Send a copy from your own collector” in the Capturing agent activity guide).";

const SIGNIN_USAGE = `Usage: spantail signin [options]

Signs this machine in to Spantail, so the Claude Code and Codex sessions you
run on it are recorded as yours. Shows a code to approve in the browser, then
writes the OpenTelemetry settings into each agent's user settings — the
agents get the authorization header from this CLI, so the token is never
written there. Signing in again replaces the machine's earlier sign-in.

Options:
  --server <url>     Instance URL, e.g. https://spantail.example.com
  --name <name>      The machine's name on the signed-in devices list
                     (default: its host name)
  --replace-otel     Replace OpenTelemetry settings you added to your own
                     agent settings (asked interactively otherwise)
  --no-claude-code   Leave Claude Code's settings untouched
  --no-codex         Leave Codex's settings untouched
  -h, --help         Show this help
`;

const SIGNOUT_USAGE = `Usage: spantail signout

Signs this machine out: revokes its token and removes what \`spantail signin\`
wrote into the agents' settings. Sessions already sent are kept.
`;

const STATUS_USAGE = `Usage: spantail status

Shows whether this machine is signed in, as whom, and whether each agent's
settings send to Spantail. Exits non-zero when the machine is not signed in.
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
	try {
		const config = loadConfig(ctx.configDir);
		if (config) return config.baseUrl;
	} catch {
		// A broken API-token config does not block signing in.
	}
	return ctx.env.SPANTAIL_API_URL;
}

/** The agents installed on this machine, minus those the user left out. */
function agentsToSetUp(
	ctx: CliContext,
	skip: Record<AgentProduct, boolean>,
): AgentProduct[] {
	const installed: Record<AgentProduct, boolean> = {
		"claude-code": existsSync(claudeDir(ctx)),
		codex: existsSync(codexDir(ctx)),
	};
	return (["claude-code", "codex"] as const).filter(
		(agent) => installed[agent] && !skip[agent],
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

async function waitForApproval(
	ctx: CliContext,
	baseUrl: string,
	machineName: string,
	currentToken: string | undefined,
): Promise<{ token: string; userName: string }> {
	const client = createClient(ctx, { baseUrl, token: "" });
	const start = await client.startConnect({
		machineName,
		...(currentToken ? { currentToken } : {}),
	});
	ctx.stdout.write(
		`To sign in, open this page in a browser and approve the code ${start.userCode}:\n  ${start.verificationUriComplete}\n\nApprove only if the page shows the same code. Waiting for approval…\n`,
	);
	const sleep = ctx.sleep ?? sleepFor;
	const deadline = Date.now() + start.expiresIn * 1000;
	while (Date.now() < deadline) {
		await sleep(start.interval * 1000);
		try {
			const result = await client.pollConnect({ deviceCode: start.deviceCode });
			if (result.status === "connected") {
				return { token: result.token, userName: result.user.name };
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

	const { token, userName } = await waitForApproval(
		ctx,
		baseUrl,
		machineName,
		previous?.baseUrl === baseUrl ? previous.token : undefined,
	);
	saveSignin(ctx.configDir, { baseUrl, token, machineName });
	ctx.stdout.write(
		`\nSigned in to ${baseUrl} as ${userName} (machine: ${machineName}).\n`,
	);

	for (const agent of agents) {
		if (agent === "claude-code") {
			const file = writeClaudeSettings(ctx, setup, replace.has(agent));
			ctx.stdout.write(`Claude Code: wrote ${file}\n`);
			continue;
		}
		const config = writeCodexConfig(ctx, setup, replace.has(agent));
		const hooks = writeCodexHooks(ctx, setup);
		ctx.stdout.write(`Codex: wrote ${config} and ${hooks}\n`);
		ctx.stdout.write(
			"  Codex asks you to review new hooks: run /hooks in Codex once and trust Spantail's.\n",
		);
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
		const client = createClient(ctx, signin);
		try {
			await client.revokeIngestConnection();
			ctx.stdout.write(
				`Revoked this machine's sign-in on ${signin.baseUrl}.\n`,
			);
		} catch (error) {
			// Already revoked: nothing left to stop.
			if (!(error instanceof SpantailApiError && error.status === 401)) {
				ctx.stderr.write(
					`warning: could not revoke the sign-in (${error instanceof Error ? error.message : String(error)}); revoke "${signin.machineName}" under Settings → Signed-in devices\n`,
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
	if (deleteSignin(ctx.configDir)) {
		ctx.stdout.write(`Removed ${signinPath(ctx.configDir)}\n`);
	} else if (!signin) {
		ctx.stdout.write("This machine is not signed in.\n");
	}
	return 0;
}

function describeAgent(ctx: CliContext, agent: AgentProduct): string {
	if (!existsSync(agent === "claude-code" ? claudeDir(ctx) : codexDir(ctx))) {
		return "not installed";
	}
	const found = detect(ctx, agent);
	switch (found.kind) {
		case "ours":
			return agent === "codex" && !hasCodexHooks(ctx)
				? "sends to Spantail; hooks missing (sign in again)"
				: "sends to Spantail";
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
			"Sign-in: not signed in — run `spantail signin` so this machine's agents send their activity\n",
		);
	} else {
		try {
			const connection = await createClient(ctx, signin).getIngestConnection();
			signedIn = true;
			ctx.stdout.write(
				`Sign-in: ${signin.baseUrl} as ${connection.user.name} (machine: ${connection.machineName})\n`,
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
	}
	return signedIn ? 0 : 1;
}
