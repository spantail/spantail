import { spawn } from "node:child_process";
import { parseArgs } from "node:util";
import { codexDir } from "../agent-settings";
import { createClient } from "../client";
import type { CliContext } from "../context";
import { UsageError } from "../errors";
import { readClaudeTranscript } from "../hook/claude-code";
import { readCodexSession, readCodexTitle } from "../hook/codex";
import { obj, str } from "../hook/jsonl";
import {
	explicitDestination,
	gitBranch,
	gitOriginUrl,
	gitTopLevel,
	isExcludedRepository,
} from "../hook/local-facts";
import { loadSignin } from "../signin-credentials";
import {
	type AgentSessionIngestInput,
	agentSessionIngestInputSchema,
	MAX_RECORDS_PER_EXPORT,
} from "../web/core";

const HOOK_USAGE = `Usage: spantail hook <claude-code|codex>

Run by the agents' hooks (the Claude Code plugin, and the Codex hooks
\`spantail signin\` sets up), with the hook's JSON on stdin. Re-reads the
session's local record and sends what OpenTelemetry does not carry — the
title, branch, repository, account, end, and the model calls and turns — to
Spantail. Returns at once and sends in the background; does nothing on a
device that is not signed in, and never fails the agent.

Options:
  --sync       Send before returning (for troubleshooting)
  -h, --help   Show this help
`;

const PRODUCTS = {
	"claude-code": "claude_code",
	codex: "codex",
} as const;
type HookProduct = keyof typeof PRODUCTS;

/** The hook payload fields a hook acts on; the rest (content included) is ignored. */
interface HookInput {
	sessionId: string;
	transcriptPath?: string;
	cwd?: string;
}

async function readAll(ctx: CliContext): Promise<string> {
	if (ctx.readStdin) return ctx.readStdin();
	const chunks: Buffer[] = [];
	for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
	return Buffer.concat(chunks).toString("utf8");
}

function parseHookInput(raw: string): HookInput | null {
	let payload: Record<string, unknown>;
	try {
		payload = obj(JSON.parse(raw));
	} catch {
		return null;
	}
	const sessionId = str(payload.session_id);
	if (!sessionId) return null;
	return {
		sessionId,
		transcriptPath: str(payload.transcript_path),
		cwd: str(payload.cwd),
	};
}

/** The request(s) for one session: facts first, then the remaining calls and turns. */
function chunked(input: AgentSessionIngestInput): AgentSessionIngestInput[] {
	const events = input.events ?? [];
	const turns = input.turns ?? [];
	const requests: AgentSessionIngestInput[] = [];
	for (
		let i = 0;
		i === 0 || i < Math.max(events.length, turns.length);
		i += MAX_RECORDS_PER_EXPORT
	) {
		const slice = {
			events: events.slice(i, i + MAX_RECORDS_PER_EXPORT),
			turns: turns.slice(i, i + MAX_RECORDS_PER_EXPORT),
		};
		const base =
			i === 0
				? input
				: withoutUndefined({
						product: input.product,
						productSessionId: input.productSessionId,
						botName: input.botName,
					});
		requests.push({
			...base,
			events: slice.events.length > 0 ? slice.events : undefined,
			turns: slice.turns.length > 0 ? slice.turns : undefined,
		});
	}
	return requests;
}

/** A git fact of a directory, when there is one. */
function inDir(
	dir: string | null | undefined,
	read: (dir: string) => string | null,
): string | undefined {
	return dir ? (read(dir) ?? undefined) : undefined;
}

function withoutUndefined<T extends object>(value: T): T {
	return Object.fromEntries(
		Object.entries(value).filter(([, v]) => v !== undefined),
	) as T;
}

/** What one hook sends for a Claude Code session, or null for an excluded repository. */
function claudeCodeIngest(
	ctx: CliContext,
	input: HookInput,
): AgentSessionIngestInput | null {
	const projectDir = ctx.env.CLAUDE_PROJECT_DIR || input.cwd;
	if (projectDir && isExcludedRepository(projectDir)) return null;
	const facts = input.transcriptPath
		? readClaudeTranscript(input.transcriptPath, input.sessionId)
		: null;
	const dir = input.cwd ?? projectDir;
	const repoRoot = projectDir ? (gitTopLevel(projectDir) ?? projectDir) : null;
	return withoutUndefined({
		product: "claude_code" as const,
		productSessionId: input.sessionId,
		startedAt: facts?.startedAt,
		endedAt: facts?.endedAt,
		title: facts?.title,
		branch: facts?.branch ?? inDir(dir, gitBranch),
		refs: facts?.refs.length ? facts.refs : undefined,
		repositoryUrl: inDir(dir, gitOriginUrl),
		account: facts?.accountId ? { id: facts.accountId } : undefined,
		events: facts?.events.length ? facts.events : undefined,
		...explicitDestination(ctx.env, repoRoot),
	});
}

/** What one hook sends for a Codex session. */
function codexIngest(
	ctx: CliContext,
	input: HookInput,
): AgentSessionIngestInput {
	const facts = input.transcriptPath
		? readCodexSession(input.transcriptPath)
		: null;
	const repoRoot = input.cwd ? (gitTopLevel(input.cwd) ?? input.cwd) : null;
	const account = withoutUndefined({
		id: facts?.accountId,
		plan: facts?.plan,
	});
	return withoutUndefined({
		product: "codex" as const,
		productSessionId: input.sessionId,
		startedAt: facts?.startedAt,
		title: readCodexTitle(codexDir(ctx), input.sessionId),
		branch: inDir(input.cwd, gitBranch) ?? facts?.branch,
		repositoryUrl: facts?.repositoryUrl ?? inDir(input.cwd, gitOriginUrl),
		account: Object.keys(account).length > 0 ? account : undefined,
		events: facts?.events.length ? facts.events : undefined,
		turns: facts?.turns.length ? facts.turns : undefined,
		...explicitDestination(ctx.env, repoRoot),
	});
}

async function send(
	ctx: CliContext,
	product: HookProduct,
	input: HookInput,
): Promise<void> {
	const signin = loadSignin(ctx.configDir);
	if (!signin) return;
	const body =
		product === "claude-code"
			? claudeCodeIngest(ctx, input)
			: codexIngest(ctx, input);
	if (!body) return;
	// A bot names itself through the environment it runs the agent in.
	const botName = ctx.env.SPANTAIL_BOT_NAME?.trim();
	if (botName) body.botName = botName;
	// The server rejects a whole request over one bad field; an optional fact
	// it would refuse is dropped instead, so it never costs the session its calls.
	const { shape } = agentSessionIngestInputSchema;
	const optionalFacts = [
		"title",
		"botName",
		"branch",
		"refs",
		"repositoryUrl",
		"account",
	] as const;
	for (const field of optionalFacts) {
		if (
			body[field] !== undefined &&
			!shape[field].safeParse(body[field]).success
		)
			delete body[field];
	}
	// Hooks run inside cloned, untrusted repositories: they send with the
	// write-only ingest token, never the device's API token.
	const client = createClient(ctx, {
		baseUrl: signin.baseUrl,
		token: signin.ingestToken,
	});
	for (const request of chunked(body)) await client.ingestAgentSession(request);
}

export async function hookCommand(
	args: string[],
	ctx: CliContext,
): Promise<number> {
	const { values, positionals } = parseArgs({
		args,
		allowPositionals: true,
		options: {
			sync: { type: "boolean" },
			// Internal: the detached worker, given the payload's fields.
			run: { type: "boolean" },
			"session-id": { type: "string" },
			transcript: { type: "string" },
			cwd: { type: "string" },
			help: { type: "boolean", short: "h" },
		},
	});
	if (values.help) {
		ctx.stdout.write(HOOK_USAGE);
		return 0;
	}
	const product = positionals[0];
	if (product !== "claude-code" && product !== "codex") {
		throw new UsageError("usage: spantail hook <claude-code|codex>");
	}

	if (values.run) {
		const sessionId = values["session-id"];
		if (!sessionId) return 0;
		await send(ctx, product, {
			sessionId,
			transcriptPath: values.transcript,
			cwd: values.cwd,
		}).catch(() => undefined);
		return 0;
	}

	const input = parseHookInput(await readAll(ctx));
	// Not signed in, or nothing to act on: the agent carries on untouched.
	if (!input || !loadSignin(ctx.configDir)) return 0;
	if (values.sync) {
		try {
			await send(ctx, product, input);
		} catch (error) {
			ctx.stderr.write(
				`spantail hook: ${error instanceof Error ? error.message : String(error)}\n`,
			);
		}
		return 0;
	}

	// Hand off to a detached worker so the turn, or the session's end, never
	// waits on reading the transcript or on the network. Only the payload's
	// session id and paths are passed on; the worker inherits the environment
	// (the launch-time destination and the agent's home among it).
	const worker = spawn(
		process.execPath,
		[
			...process.execArgv,
			process.argv[1] ?? "",
			"hook",
			product,
			"--run",
			"--session-id",
			input.sessionId,
			...(input.transcriptPath ? ["--transcript", input.transcriptPath] : []),
			...(input.cwd ? ["--cwd", input.cwd] : []),
		],
		{ detached: true, stdio: "ignore", env: ctx.env as NodeJS.ProcessEnv },
	);
	worker.on("error", () => undefined);
	worker.unref();
	return 0;
}

export async function otelHeadersCommand(
	args: string[],
	ctx: CliContext,
): Promise<number> {
	const { values } = parseArgs({
		args,
		options: { server: { type: "string" } },
		strict: false,
	});
	const signin = loadSignin(ctx.configDir);
	// The agent pauses its export while the helper fails, so nothing is sent
	// from a device that is not signed in, nor to a server it is not signed
	// in to.
	if (!signin) {
		ctx.stderr.write(
			"spantail: this device is not signed in; run `spantail signin`\n",
		);
		return 1;
	}
	if (values.server !== signin.baseUrl) {
		ctx.stderr.write(
			`spantail: this device is signed in to ${signin.baseUrl}, not ${String(values.server)}; run \`spantail signin\`\n`,
		);
		return 1;
	}
	ctx.stdout.write(
		`${JSON.stringify({ Authorization: `Bearer ${signin.ingestToken}` })}\n`,
	);
	return 0;
}
