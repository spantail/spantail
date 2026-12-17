import { spawn } from "node:child_process";
import { parseArgs } from "node:util";
import { type AgentProduct, codexDir } from "../agent-settings";
import { createClient } from "../client";
import type { CliContext } from "../context";
import { UsageError } from "../errors";
import { readClaudeTranscript } from "../hook/claude-code";
import {
	type CodexSessionFacts,
	findCodexSubagents,
	readCodexSession,
	readCodexTitle,
} from "../hook/codex";
import { obj, str } from "../hook/jsonl";
import {
	explicitDestination,
	gitBranch,
	gitOriginUrl,
	gitTopLevel,
	isExcludedRepository,
} from "../hook/local-facts";
import {
	deletePosition,
	loadPosition,
	pruneSendState,
	saveLastSend,
	savePosition,
} from "../hook/send-state";
import { loadSignin, type Signin } from "../signin-credentials";
import {
	type AgentSessionIngestInput,
	agentSessionIngestInputSchema,
} from "../web/core";
import { SpantailApiError } from "../web/sdk";

const HOOK_USAGE = `Usage: spantail hook <claude-code|codex>

Run by the hooks \`spantail signin\` sets up in Claude Code and Codex, with
the hook's JSON on stdin. Re-reads the session's local record and sends what
OpenTelemetry does not carry — the title, branch, repository, account, end,
and the model calls and turns — to Spantail. Sends only the calls and turns
not sent yet, and all of them again when the session ends or is resumed. A
Codex session's subagents are sent as part of it.
Returns at once and sends in the background; does nothing on a device that is
not signed in, and never fails the agent. \`spantail status\` shows whether the
last send succeeded.

Options:
  --sync       Send before returning (for troubleshooting)
  -h, --help   Show this help
`;

/**
 * Calls and turns per request. Workers Free allows 10 ms of CPU time per
 * request; storing 300 calls took about 1 ms where 5,000 took 13 ms (#443).
 */
export const RECORDS_PER_REQUEST = 300;

/**
 * Which of a session's calls and turns a hook sends: those not sent yet, all
 * of them, or all of them for the last time. Sending everything again repairs
 * whatever the position on this device is wrong about.
 */
const SEND_MODES = ["new", "all", "end"] as const;
type SendMode = (typeof SEND_MODES)[number];

/** The hook payload fields a hook acts on; the rest (content included) is ignored. */
interface HookInput {
	sessionId: string;
	transcriptPath?: string;
	/**
	 * The subagent that stopped, by its own session file; `sessionId` is then its
	 * top-level session. Codex's `SubagentStop` only.
	 */
	subagentPath?: string;
	cwd?: string;
	send: SendMode;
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
	const subagentPath = str(payload.agent_transcript_path);
	// Its `transcript_path` is the file of the session that started the
	// subagent, which may be a subagent too, so it stands for neither.
	if (payload.hook_event_name === "SubagentStop" && !subagentPath) return null;
	return {
		sessionId,
		transcriptPath: str(payload.transcript_path),
		subagentPath,
		cwd: str(payload.cwd),
		send:
			payload.hook_event_name === "SessionEnd"
				? "end"
				: payload.source === "resume"
					? "all"
					: "new",
	};
}

type IngestEvent = NonNullable<AgentSessionIngestInput["events"]>[number];
type IngestTurn = NonNullable<AgentSessionIngestInput["turns"]>[number];

/** One call or turn; the key tells it from the session's others. */
interface SessionRecord {
	key: string;
	time: string;
	event?: IngestEvent;
	turn?: IngestTurn;
}

/**
 * The session's calls and turns, oldest first, always in the same order. One
 * the server would refuse is left out: it would otherwise hold back all that
 * come after it, every time.
 */
function sessionRecords(body: AgentSessionIngestInput): SessionRecord[] {
	const { shape } = agentSessionIngestInputSchema;
	const eventSchema = shape.events.unwrap().element;
	const turnSchema = shape.turns.unwrap().element;
	const records: SessionRecord[] = [
		...(body.events ?? [])
			.filter((event) => eventSchema.safeParse(event).success)
			.map((event) => ({
				key: event.requestId,
				time: event.timestamp,
				event,
			})),
		...(body.turns ?? [])
			.filter((turn) => turnSchema.safeParse(turn).success)
			.map((turn) => ({
				key: `turn:${turn.startedAt}/${turn.endedAt}`,
				time: turn.endedAt,
				turn,
			})),
	];
	const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
	return records.sort(
		(a, b) => compare(a.time, b.time) || compare(a.key, b.key),
	);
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

/**
 * What one hook sends for Codex: the subagent that stopped, or the session and
 * all its subagents — one can still be missing when its own hook did not run.
 */
function codexIngests(
	ctx: CliContext,
	input: HookInput,
): AgentSessionIngestInput[] {
	const subagents = input.subagentPath
		? [input.subagentPath]
		: input.transcriptPath
			? findCodexSubagents(input.transcriptPath, input.sessionId)
			: [];
	return [
		...(input.subagentPath ? [] : [codexIngest(ctx, input)]),
		...subagents.flatMap((file) => codexSubagentIngest(file, input) ?? []),
	];
}

/**
 * What is sent for a subagent: its model calls, in its top-level session. The
 * facts of where it ran are that session's, and so is the agent time, which
 * already spans it.
 */
function codexSubagentIngest(
	file: string,
	input: HookInput,
): AgentSessionIngestInput | null {
	const facts = readCodexSession(file);
	if (!facts.sessionId) return null;
	return withoutUndefined({
		product: "codex" as const,
		productSessionId: facts.sessionId,
		topLevelProductSessionId: input.sessionId,
		startedAt: facts.startedAt,
		account: codexAccount(facts),
		events: facts.events.length ? facts.events : undefined,
	});
}

function codexAccount(facts: CodexSessionFacts | null) {
	const account = withoutUndefined({
		id: facts?.accountId,
		plan: facts?.plan,
	});
	return Object.keys(account).length > 0 ? account : undefined;
}

/** What one hook sends for a Codex session itself. */
function codexIngest(
	ctx: CliContext,
	input: HookInput,
): AgentSessionIngestInput {
	const facts = input.transcriptPath
		? readCodexSession(input.transcriptPath)
		: null;
	const repoRoot = input.cwd ? (gitTopLevel(input.cwd) ?? input.cwd) : null;
	return withoutUndefined({
		product: "codex" as const,
		productSessionId: input.sessionId,
		startedAt: facts?.startedAt,
		title: readCodexTitle(codexDir(ctx), input.sessionId),
		branch: inDir(input.cwd, gitBranch) ?? facts?.branch,
		repositoryUrl: facts?.repositoryUrl ?? inDir(input.cwd, gitOriginUrl),
		account: codexAccount(facts),
		events: facts?.events.length ? facts.events : undefined,
		turns: facts?.turns.length ? facts.turns : undefined,
		...explicitDestination(ctx.env, repoRoot),
	});
}

/**
 * Sends the session's facts and its records, oldest first, in small requests,
 * and stops at the first that fails. The order matters for Codex: the server
 * drops the provisional calls up to the latest one sent (docs/data-model.md,
 * Idempotency), so sending past a gap would lose the calls in it. The next
 * hook continues where this one stopped. A subagent has a position of its own,
 * like any session, and one with nothing new sends nothing.
 */
async function sendSession(
	ctx: CliContext,
	signin: Signin,
	product: AgentProduct,
	mode: SendMode,
	body: AgentSessionIngestInput,
): Promise<void> {
	const sessionId = body.productSessionId;
	// Hooks run inside cloned, untrusted repositories: they send with the
	// write-only ingest token, never the device's API token.
	const client = createClient(ctx, {
		baseUrl: signin.baseUrl,
		token: signin.ingestToken,
	});
	const records = sessionRecords(body);
	let sent = 0;
	if (mode === "new") {
		// The position holds only while the same record is at its place: one that
		// was written late, with an earlier time, moves it, and all are sent.
		const position = loadPosition(ctx.configDir, signin, product, sessionId);
		if (position && records[position.count - 1]?.key === position.last) {
			sent = position.count;
			if (body.topLevelProductSessionId && sent === records.length) return;
		}
	}
	const { events: _events, turns: _turns, ...facts } = body;
	let base: AgentSessionIngestInput = facts;
	try {
		do {
			const chunk = records.slice(sent, sent + RECORDS_PER_REQUEST);
			const events = chunk.flatMap((record) => record.event ?? []);
			const turns = chunk.flatMap((record) => record.turn ?? []);
			await client.ingestAgentSession({
				...base,
				...(events.length > 0 && { events }),
				...(turns.length > 0 && { turns }),
			});
			sent += chunk.length;
			const last = chunk.at(-1);
			if (last && mode !== "end") {
				savePosition(ctx.configDir, signin, product, sessionId, {
					count: sent,
					last: last.key,
				});
			}
			// The facts go once; the rest only names the session.
			base = withoutUndefined({
				product: body.product,
				productSessionId: body.productSessionId,
				botName: body.botName,
			});
		} while (sent < records.length);
	} finally {
		// An ended session has no position, so one resumed later starts over.
		if (mode === "end") {
			deletePosition(ctx.configDir, product, sessionId);
		}
	}
}

/** Why a send failed, on one line; part of it may come from the server. */
function failureReason(error: unknown): string {
	const message = error instanceof Error ? error.message : String(error);
	const status = error instanceof SpantailApiError ? ` (${error.status})` : "";
	return `${message.replace(/[\p{Cc}\s]+/gu, " ").slice(0, 300)}${status}`;
}

async function send(
	ctx: CliContext,
	product: AgentProduct,
	input: HookInput,
): Promise<void> {
	const signin = loadSignin(ctx.configDir);
	if (!signin) return;
	pruneSendState(ctx.configDir);
	const bodies =
		product === "claude-code"
			? [claudeCodeIngest(ctx, input) ?? []].flat()
			: codexIngests(ctx, input);
	if (bodies.length === 0) return;
	// Each session stops at its own first failure, and none holds back another.
	const failures: unknown[] = [];
	for (const body of bodies) {
		try {
			prepare(ctx, body);
			await sendSession(ctx, signin, product, input.send, body);
		} catch (error) {
			failures.push(error);
		}
	}
	const at = new Date().toISOString();
	if (failures.length === 0) {
		saveLastSend(ctx.configDir, signin, product, { at });
		return;
	}
	saveLastSend(ctx.configDir, signin, product, {
		at,
		error: failureReason(failures[0]),
	});
	throw failures[0];
}

/** Names the bot, and drops the optional facts the server would refuse. */
function prepare(ctx: CliContext, body: AgentSessionIngestInput) {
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
			subagent: { type: "string" },
			cwd: { type: "string" },
			send: { type: "string" },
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
			subagentPath: values.subagent,
			cwd: values.cwd,
			send: SEND_MODES.find((mode) => mode === values.send) ?? "new",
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
			...(input.subagentPath ? ["--subagent", input.subagentPath] : []),
			...(input.cwd ? ["--cwd", input.cwd] : []),
			"--send",
			input.send,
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
