import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { parse as parseToml } from "smol-toml";

import type { CliContext } from "./context";
import { CliError } from "./errors";

/**
 * The agent user settings that signing in writes (docs/data-model.md,
 * "Signing in on a device"): Claude Code's `settings.json` and Codex's
 * `config.toml` and `hooks.json`. Each agent gets the OTLP destination, a
 * header helper that runs this CLI, so the ingest token never lands in a
 * settings file, and the hooks that run `spantail hook`.
 */

export type AgentProduct = "claude-code" | "codex";

export const AGENT_LABELS: Record<AgentProduct, string> = {
	"claude-code": "Claude Code",
	codex: "Codex",
};

/** The CLI subcommand the agents run as their header helper. */
const HEADER_HELPER_SUBCOMMAND = "otel-headers";

function homeDir(ctx: CliContext): string {
	return ctx.homeDir ?? os.homedir();
}

export function claudeDir(ctx: CliContext): string {
	return ctx.env.CLAUDE_CONFIG_DIR || path.join(homeDir(ctx), ".claude");
}

export function codexDir(ctx: CliContext): string {
	return ctx.env.CODEX_HOME || path.join(homeDir(ctx), ".codex");
}

/** System-wide settings an administrator manages; they override user settings. */
function managedSettingsPaths(ctx: CliContext): {
	claudeCode: string[];
	codex: string[];
} {
	if (ctx.managedSettings) return ctx.managedSettings;
	const claudeCode =
		process.platform === "darwin"
			? ["/Library/Application Support/ClaudeCode/managed-settings.json"]
			: process.platform === "win32"
				? ["C:\\Program Files\\ClaudeCode\\managed-settings.json"]
				: ["/etc/claude-code/managed-settings.json"];
	const codex =
		process.platform === "win32"
			? []
			: ["/etc/codex/managed_config.toml", "/etc/codex/requirements.toml"];
	return { claudeCode, codex };
}

/** Quotes one shell word only when it needs it. */
function shellWord(word: string): string {
	return /^[\w@%+=:,./-]+$/.test(word)
		? word
		: `'${word.replaceAll("'", "'\\''")}'`;
}

/**
 * The absolute path of the `spantail` executable on PATH. The agents run it
 * as their header helper and hook entry, so it must stay where it is: a CLI
 * run through `npx` lives in a cache that can disappear.
 */
export function resolveSpantailCommand(ctx: CliContext): string {
	const dirs = (ctx.env.PATH ?? "").split(path.delimiter).filter(Boolean);
	const names =
		process.platform === "win32"
			? ["spantail.cmd", "spantail.exe", "spantail"]
			: ["spantail"];
	for (const dir of dirs) {
		for (const name of names) {
			const candidate = path.join(dir, name);
			if (existsSync(candidate)) return shellWord(candidate);
		}
	}
	throw new CliError(
		"the spantail command is not on your PATH; install the CLI (npm install --global spantail) so your agents can run it, then sign in again",
	);
}

/**
 * The helper names the server its exporter sends to, so a helper left behind
 * by an earlier sign-in never hands the current token to another server.
 */
function headerHelperCommand(setup: AgentSetup): string {
	return `${setup.spantail} ${HEADER_HELPER_SUBCOMMAND} --server ${setup.baseUrl}`;
}

function hookCommand(spantail: string, product: AgentProduct): string {
	return `${spantail} hook ${product}`;
}

function isOurHelper(value: unknown): boolean {
	return (
		typeof value === "string" &&
		value.includes("spantail") &&
		value.includes(` ${HEADER_HELPER_SUBCOMMAND}`)
	);
}

// The OTLP endpoint sits outside the API version (the OpenTelemetry spec
// decides the /v1/logs path the exporter appends). Before v2.0.0 it was under
// /api/v2; signing out still recognizes that endpoint as ours.
function otlpEndpoint(baseUrl: string): string {
	return `${baseUrl.replace(/\/+$/, "")}/api/otlp`;
}
const OUR_OTLP_PATH = /\/api\/(?:v2\/)?otlp$/;

// --- Existing OpenTelemetry configuration ---------------------------------

/**
 * What signing in found for one agent. `managed` and `environment` can never
 * be overwritten; `user` only after the user confirms.
 */
export type ExistingOtel =
	| { kind: "none" }
	| { kind: "ours" }
	| { kind: "user"; where: string }
	| { kind: "managed"; where: string }
	| { kind: "environment"; names: string[] };

/** The variables that point Claude Code's OpenTelemetry export somewhere. */
const CLAUDE_OTEL_VARS = [
	"OTEL_LOGS_EXPORTER",
	"OTEL_METRICS_EXPORTER",
	"OTEL_TRACES_EXPORTER",
	"OTEL_EXPORTER_OTLP_ENDPOINT",
	"OTEL_EXPORTER_OTLP_LOGS_ENDPOINT",
	"OTEL_EXPORTER_OTLP_METRICS_ENDPOINT",
	"OTEL_EXPORTER_OTLP_HEADERS",
	"OTEL_EXPORTER_OTLP_LOGS_HEADERS",
	"OTEL_EXPORTER_OTLP_METRICS_HEADERS",
] as const;

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads a JSON object file; null when it does not exist. */
function readJsonObject(file: string): JsonObject | null {
	let raw: string;
	try {
		raw = readFileSync(file, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
		throw error;
	}
	if (raw.trim() === "") return {};
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		throw new CliError(`${file} is not valid JSON; fix it and try again`);
	}
	if (!isObject(parsed)) {
		throw new CliError(`${file} does not hold a JSON object`);
	}
	return parsed;
}

function writeJsonObject(file: string, value: JsonObject): void {
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function claudeOtelNames(settings: JsonObject | null): string[] {
	if (!settings) return [];
	const env = isObject(settings.env) ? settings.env : {};
	const names: string[] = CLAUDE_OTEL_VARS.filter(
		(name) => env[name] !== undefined,
	);
	if (settings.otelHeadersHelper !== undefined) names.push("otelHeadersHelper");
	return names;
}

export function claudeSettingsPath(ctx: CliContext): string {
	return path.join(claudeDir(ctx), "settings.json");
}

export function detectClaudeOtel(ctx: CliContext): ExistingOtel {
	for (const file of managedSettingsPaths(ctx).claudeCode) {
		if (claudeOtelNames(readJsonObject(file)).length > 0) {
			return { kind: "managed", where: file };
		}
	}
	const user = readJsonObject(claudeSettingsPath(ctx));
	const userEnv = isObject(user?.env) ? user.env : {};
	// A variable set when Claude Code (or this shell) was launched overrides
	// user settings. One whose value matches the user settings came from them —
	// Claude Code passes its settings' env to the processes it starts.
	const launched = CLAUDE_OTEL_VARS.filter(
		(name) =>
			ctx.env[name] !== undefined && ctx.env[name] !== String(userEnv[name]),
	);
	if (launched.length > 0) return { kind: "environment", names: launched };
	if (isOurHelper(user?.otelHeadersHelper)) return { kind: "ours" };
	if (claudeOtelNames(user).length > 0) {
		return { kind: "user", where: claudeSettingsPath(ctx) };
	}
	return { kind: "none" };
}

// Codex: `config.toml` holds the exporter; the block signing in writes is
// fenced by these markers so signing out removes exactly it.
const CODEX_BEGIN =
	"# BEGIN spantail — written by `spantail signin`, removed by `spantail signout`";
const CODEX_END = "# END spantail";

export function codexConfigPath(ctx: CliContext): string {
	return path.join(codexDir(ctx), "config.toml");
}

function codexHooksPath(ctx: CliContext): string {
	return path.join(codexDir(ctx), "hooks.json");
}

function readText(file: string): string | null {
	try {
		return readFileSync(file, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
		throw error;
	}
}

function parseTomlFile(file: string, text: string): JsonObject {
	try {
		return parseToml(text) as JsonObject;
	} catch {
		throw new CliError(`${file} is not valid TOML; fix it and try again`);
	}
}

/** Removes the block signing in wrote, markers included. */
function stripCodexBlock(text: string): string {
	const begin = text.indexOf(CODEX_BEGIN);
	if (begin === -1) return text;
	const end = text.indexOf(CODEX_END, begin);
	if (end === -1) return text;
	const after = text.indexOf("\n", end);
	return text.slice(0, begin) + (after === -1 ? "" : text.slice(after + 1));
}

export function detectCodexOtel(ctx: CliContext): ExistingOtel {
	for (const file of managedSettingsPaths(ctx).codex) {
		const text = readText(file);
		if (text !== null && parseTomlFile(file, text).otel !== undefined) {
			return { kind: "managed", where: file };
		}
	}
	const file = codexConfigPath(ctx);
	const text = readText(file);
	if (text === null) return { kind: "none" };
	parseTomlFile(file, text);
	const rest = stripCodexBlock(text);
	if (parseTomlFile(file, rest).otel !== undefined) {
		return { kind: "user", where: file };
	}
	return rest === text ? { kind: "none" } : { kind: "ours" };
}

// --- Writing and removing --------------------------------------------------

export interface AgentSetup {
	baseUrl: string;
	/** The `spantail` executable, as the agents should run it. */
	spantail: string;
}

/** Claude Code's settings env written by signing in. */
function claudeEnv(baseUrl: string): Record<string, string> {
	return {
		CLAUDE_CODE_ENABLE_TELEMETRY: "1",
		OTEL_LOGS_EXPORTER: "otlp",
		OTEL_METRICS_EXPORTER: "otlp",
		OTEL_EXPORTER_OTLP_PROTOCOL: "http/json",
		OTEL_EXPORTER_OTLP_ENDPOINT: otlpEndpoint(baseUrl),
		OTEL_METRICS_INCLUDE_REPOSITORY: "true",
	};
}

/**
 * Writes Claude Code's user settings, its hooks among them. With `replace`, the user's own
 * OpenTelemetry settings (already confirmed) are dropped first.
 */
export function writeClaudeSettings(
	ctx: CliContext,
	setup: AgentSetup,
	replace: boolean,
): string {
	const file = claudeSettingsPath(ctx);
	const settings = withHooks(
		file,
		readJsonObject(file) ?? {},
		"claude-code",
		setup,
	);
	const env = isObject(settings.env) ? { ...settings.env } : {};
	if (replace) for (const name of CLAUDE_OTEL_VARS) delete env[name];
	Object.assign(env, claudeEnv(setup.baseUrl));
	settings.env = env;
	settings.otelHeadersHelper = headerHelperCommand(setup);
	writeJsonObject(file, settings);
	return file;
}

/** Removes what signing in wrote; returns whether anything changed. */
export function removeClaudeSettings(ctx: CliContext): boolean {
	const file = claudeSettingsPath(ctx);
	const current = readJsonObject(file);
	if (!current) return false;
	const settings = withoutOurHooks(current, "claude-code");
	const hooksRemoved = settings !== current;
	if (
		hooksRemoved &&
		isObject(settings.hooks) &&
		Object.keys(settings.hooks).length === 0
	) {
		delete settings.hooks;
	}
	// The user may have replaced the OpenTelemetry settings since; the hooks are
	// removed either way.
	if (!isOurHelper(settings.otelHeadersHelper)) {
		if (hooksRemoved) writeJsonObject(file, settings);
		return hooksRemoved;
	}
	delete settings.otelHeadersHelper;
	if (isObject(settings.env)) {
		const env = { ...settings.env };
		const endpoint = String(env.OTEL_EXPORTER_OTLP_ENDPOINT ?? "");
		const ours = claudeEnv(endpoint.replace(OUR_OTLP_PATH, ""));
		for (const [name, value] of Object.entries(ours)) {
			if (env[name] === value) delete env[name];
		}
		if (OUR_OTLP_PATH.test(endpoint)) delete env.OTEL_EXPORTER_OTLP_ENDPOINT;
		if (Object.keys(env).length === 0) delete settings.env;
		else settings.env = env;
	}
	writeJsonObject(file, settings);
	return true;
}

function tomlString(value: string): string {
	return JSON.stringify(value);
}

/**
 * Drops the user's own `[otel]` table — its header sections and root-level
 * `otel.` keys — after they confirmed replacing it. Anything the text edit
 * cannot remove cleanly stops signing in rather than guessing.
 */
function stripUserOtel(file: string, text: string): string {
	const lines = text.split("\n");
	const kept: string[] = [];
	let inTable = false;
	let inOtel = false;
	for (const line of lines) {
		const header = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(#.*)?$/.exec(line);
		if (header) {
			inTable = true;
			inOtel = /^otel(\s*\.|$)/.test(header[1] ?? "");
			if (inOtel) continue;
		}
		if (inOtel) continue;
		if (!inTable && /^\s*otel\s*[.=]/.test(line)) continue;
		kept.push(line);
	}
	const result = kept.join("\n");
	if (parseTomlFile(file, result).otel !== undefined) {
		throw new CliError(
			`could not remove the OpenTelemetry settings from ${file}; remove its [otel] settings by hand and sign in again`,
		);
	}
	return result;
}

export function writeCodexConfig(
	ctx: CliContext,
	setup: AgentSetup,
	replace: boolean,
): string {
	const file = codexConfigPath(ctx);
	let text = stripCodexBlock(readText(file) ?? "");
	if (replace) text = stripUserOtel(file, text);
	// Root-level dotted keys, placed first: a table header later in the file
	// cannot swallow them, and they never reopen a table the file defines.
	const block = [
		CODEX_BEGIN,
		`otel.headers_helper = ${tomlString(headerHelperCommand(setup))}`,
		`otel.exporter = { otlp-http = { endpoint = ${tomlString(`${otlpEndpoint(setup.baseUrl)}/v1/logs`)}, protocol = "json" } }`,
		CODEX_END,
		"",
	].join("\n");
	const next = block + text;
	parseTomlFile(file, next);
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, next);
	return file;
}

export function removeCodexConfig(ctx: CliContext): boolean {
	const file = codexConfigPath(ctx);
	const text = readText(file);
	if (text === null) return false;
	const next = stripCodexBlock(text);
	if (next === text) return false;
	writeFileSync(file, next);
	return true;
}

// --- Hooks -----------------------------------------------------------------

/**
 * The events whose hooks report a session's facts and re-read it. Claude Code
 * runs `Stop` in the background; it waits for `SessionEnd`, but by default for
 * 1.5 seconds only, and cancels what takes longer. Codex runs `SubagentStop`
 * for a subagent at any depth, also after its session's `Stop`. Codex asks its
 * user to trust the hooks again when this list changes.
 */
const HOOK_EVENTS: Record<AgentProduct, Record<string, JsonObject>> = {
	"claude-code": { Stop: { async: true }, SessionEnd: { timeout: 10 } },
	codex: {
		SessionStart: { timeout: 10 },
		Stop: { timeout: 10 },
		SubagentStop: { timeout: 10 },
		SessionEnd: { timeout: 10 },
	},
};

function hooksPath(ctx: CliContext, agent: AgentProduct): string {
	return agent === "claude-code"
		? claudeSettingsPath(ctx)
		: codexHooksPath(ctx);
}

function isOurHook(hook: unknown, agent: AgentProduct): boolean {
	return (
		isObject(hook) &&
		typeof hook.command === "string" &&
		hook.command.includes("spantail") &&
		hook.command.trimEnd().endsWith(` hook ${agent}`)
	);
}

function isOurHookGroup(group: unknown, agent: AgentProduct): boolean {
	return (
		isObject(group) &&
		Array.isArray(group.hooks) &&
		group.hooks.some((hook) => isOurHook(hook, agent))
	);
}

/**
 * The file's settings without the hooks signing in wrote; the same object when
 * it holds none. Only our commands are removed: a group the user shares with
 * other commands keeps them, and a group or event is dropped only when nothing
 * else is left in it.
 */
function withoutOurHooks(config: JsonObject, agent: AgentProduct): JsonObject {
	if (!isObject(config.hooks)) return config;
	const hooks = { ...config.hooks };
	let found = false;
	for (const [event, groups] of Object.entries(hooks)) {
		if (!Array.isArray(groups)) continue;
		if (!groups.some((group) => isOurHookGroup(group, agent))) continue;
		found = true;
		const kept = groups.flatMap((group) => {
			if (!isOurHookGroup(group, agent)) return [group];
			const rest = (group as { hooks: unknown[] }).hooks.filter(
				(hook) => !isOurHook(hook, agent),
			);
			return rest.length > 0 ? [{ ...(group as JsonObject), hooks: rest }] : [];
		});
		if (kept.length > 0) hooks[event] = kept;
		else delete hooks[event];
	}
	return found ? { ...config, hooks } : config;
}

/** The file's settings with our hooks added once, after the user's own. */
function withHooks(
	file: string,
	settings: JsonObject,
	agent: AgentProduct,
	setup: AgentSetup,
): JsonObject {
	const config = withoutOurHooks(settings, agent);
	if (config.hooks !== undefined && !isObject(config.hooks)) {
		throw new CliError(
			`"hooks" in ${file} is not an object; fix it and try again`,
		);
	}
	const hooks = { ...config.hooks };
	for (const [event, options] of Object.entries(HOOK_EVENTS[agent])) {
		const groups = hooks[event] ?? [];
		if (!Array.isArray(groups)) {
			throw new CliError(
				`"hooks.${event}" in ${file} is not a list; fix it and try again`,
			);
		}
		const command = hookCommand(setup.spantail, agent);
		hooks[event] = [
			...groups,
			{ hooks: [{ type: "command", command, ...options }] },
		];
	}
	return { ...config, hooks };
}

/**
 * Stops signing in, before a token is issued, when the agent's hooks cannot be
 * added to its settings without losing what is there.
 */
export function checkHooks(
	ctx: CliContext,
	agent: AgentProduct,
	setup: AgentSetup,
): void {
	const file = hooksPath(ctx, agent);
	withHooks(file, readJsonObject(file) ?? {}, agent, setup);
}

export function writeCodexHooks(ctx: CliContext, setup: AgentSetup): string {
	const file = codexHooksPath(ctx);
	writeJsonObject(
		file,
		withHooks(file, readJsonObject(file) ?? {}, "codex", setup),
	);
	return file;
}

export function removeCodexHooks(ctx: CliContext): boolean {
	const file = codexHooksPath(ctx);
	const config = readJsonObject(file);
	if (!config) return false;
	const next = withoutOurHooks(config, "codex");
	if (next === config) return false;
	writeJsonObject(file, next);
	return true;
}

/** Whether the agent's settings hold every hook signing in writes. */
export function hasHooks(ctx: CliContext, agent: AgentProduct): boolean {
	const config = readJsonObject(hooksPath(ctx, agent));
	const hooks = isObject(config?.hooks) ? config.hooks : {};
	return Object.keys(HOOK_EVENTS[agent]).every((event) => {
		const groups = hooks[event];
		return (
			Array.isArray(groups) &&
			groups.some((group) => isOurHookGroup(group, agent))
		);
	});
}

/** The setting that keeps an agent from running the user's hooks, if any. */
export function hooksTurnedOffBy(
	ctx: CliContext,
	agent: AgentProduct,
): string | null {
	const managed = managedSettingsPaths(ctx);
	if (agent === "claude-code") {
		for (const file of [...managed.claudeCode, claudeSettingsPath(ctx)]) {
			const settings = readJsonObject(file);
			if (settings?.disableAllHooks === true) {
				return `disableAllHooks in ${file}`;
			}
			// Only managed settings can set this one.
			if (
				file !== claudeSettingsPath(ctx) &&
				settings?.allowManagedHooksOnly === true
			) {
				return `allowManagedHooksOnly in ${file}`;
			}
		}
		return null;
	}
	for (const file of [...managed.codex, codexConfigPath(ctx)]) {
		const text = readText(file);
		const config = text === null ? {} : parseTomlFile(file, text);
		if (config.allow_managed_hooks_only === true) {
			return `allow_managed_hooks_only in ${file}`;
		}
		if (isObject(config.features) && config.features.hooks === false) {
			return `features.hooks in ${file}`;
		}
	}
	return null;
}
