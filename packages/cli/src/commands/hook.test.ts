import { execFileSync } from "node:child_process";
import {
	appendFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	statSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runCli } from "../cli";
import { loadLastSend } from "../hook/send-state";
import { loadSignin, saveSignin } from "../signin-credentials";
import { createTestContext, fakeApi } from "../test-helpers";
import { RECORDS_PER_REQUEST } from "./hook";

const fixture = (name: string) =>
	path.join(import.meta.dirname, "..", "hook", "__fixtures__", name);

/** A git repository with an origin remote, on a branch. */
function repo(): string {
	const dir = mkdtempSync(path.join(os.tmpdir(), "spantail-repo-"));
	const git = (...args: string[]) =>
		execFileSync("git", ["-C", dir, ...args], { stdio: "ignore" });
	git("init", "-q", "-b", "main");
	git("remote", "add", "origin", "git@github.com:acme/site.git");
	return dir;
}

function hookContext(payload: unknown, signedIn = true) {
	const api = fakeApi([
		{
			method: "POST",
			path: "/ingest/agent-sessions",
			status: 204,
			body: null,
		},
	]);
	const test = createTestContext({ fetch: api.fetch });
	test.ctx.homeDir = mkdtempSync(path.join(os.tmpdir(), "spantail-home-"));
	test.ctx.readStdin = async () => JSON.stringify(payload);
	if (signedIn) {
		saveSignin(test.configDir, {
			baseUrl: "https://spantail.example.com",
			ingestToken: "spantail_uit_abc",
			apiToken: "spantail_dat_abc",
			machineName: "m",
		});
	}
	return { ...test, calls: api.calls };
}

it("sends a Claude Code session's facts and re-read calls with the ingest token", async () => {
	const cwd = repo();
	mkdirSync(path.join(cwd, ".spantail"));
	writeFileSync(
		path.join(cwd, ".spantail", "config.json"),
		JSON.stringify({ workspaceId: "ws-1", projectId: "p-1", apiUrl: "x" }),
	);
	const { ctx, calls } = hookContext({
		session_id: "sess-1",
		transcript_path: fixture("claude-transcript.jsonl"),
		cwd,
		hook_event_name: "Stop",
		last_assistant_message: "never sent",
	});
	expect(await runCli(["hook", "claude-code", "--sync"], ctx)).toBe(0);
	expect(calls).toHaveLength(1);
	expect(calls[0]?.headers.authorization).toBe("Bearer spantail_uit_abc");
	const body = calls[0]?.body as Record<string, unknown>;
	expect(body).toMatchObject({
		product: "claude_code",
		productSessionId: "sess-1",
		startedAt: "2026-06-21T10:52:36.463Z",
		endedAt: "2026-06-21T11:20:00.000Z",
		title: "Refactor the auth flow",
		branch: "feature/auth-refactor",
		refs: ["github:acme/site#128", "github:acme/site#129"],
		repositoryUrl: "git@github.com:acme/site.git",
		account: { id: "00000000-0000-4000-8000-0000000000aa" },
		workspaceId: "ws-1",
		projectId: "p-1",
	});
	expect(body.events).toHaveLength(2);
	expect(JSON.stringify(body)).not.toContain("never sent");
	expect(JSON.stringify(body)).not.toContain("apiUrl");
});

it("lets a launch-time destination win over the link file", async () => {
	const cwd = repo();
	mkdirSync(path.join(cwd, ".spantail"));
	writeFileSync(
		path.join(cwd, ".spantail", "config.json"),
		JSON.stringify({ workspaceId: "ws-1" }),
	);
	const { ctx, calls } = hookContext({ session_id: "s", cwd });
	ctx.env.SPANTAIL_WORKSPACE_ID = "ws-env";
	await runCli(["hook", "claude-code", "--sync"], ctx);
	expect(calls[0]?.body).toMatchObject({ workspaceId: "ws-env" });
	expect(calls[0]?.body).not.toHaveProperty("projectId");
});

it("sends nothing for a repository excluded from Spantail", async () => {
	const cwd = repo();
	mkdirSync(path.join(cwd, ".claude"));
	writeFileSync(
		path.join(cwd, ".claude", "settings.local.json"),
		JSON.stringify({
			env: { OTEL_LOGS_EXPORTER: "none", OTEL_METRICS_EXPORTER: "none" },
		}),
	);
	const { ctx, calls } = hookContext({
		session_id: "sess-1",
		transcript_path: fixture("claude-transcript.jsonl"),
		cwd,
	});
	ctx.env.CLAUDE_PROJECT_DIR = cwd;
	expect(await runCli(["hook", "claude-code", "--sync"], ctx)).toBe(0);
	expect(calls).toHaveLength(0);
});

it("does nothing, quietly, on a device that is not signed in", async () => {
	const { ctx, calls, stderr } = hookContext(
		{ session_id: "s", cwd: repo() },
		false,
	);
	expect(await runCli(["hook", "claude-code"], ctx)).toBe(0);
	expect(await runCli(["hook", "codex", "--sync"], ctx)).toBe(0);
	expect(calls).toHaveLength(0);
	expect(stderr.text()).toBe("");
});

it("sends a Codex session's account, plan, turns, and title", async () => {
	const cwd = repo();
	const { ctx, calls } = hookContext({
		session_id: "cx-1",
		transcript_path: fixture("codex-rollout.jsonl"),
		cwd,
		hook_event_name: "Stop",
	});
	writeFileSync(
		path.join(ctx.homeDir ?? "", "session_index.jsonl"),
		`${JSON.stringify({ id: "cx-1", thread_name: "Fix the build" })}\n`,
	);
	ctx.env.CODEX_HOME = ctx.homeDir;
	expect(await runCli(["hook", "codex", "--sync"], ctx)).toBe(0);
	const body = calls[0]?.body as Record<string, unknown>;
	expect(body).toMatchObject({
		product: "codex",
		productSessionId: "cx-1",
		title: "Fix the build",
		repositoryUrl: "git@github.com:acme/site.git",
		account: { id: "acct-9", plan: "pro" },
		turns: [
			{
				startedAt: "2026-12-07T14:14:09.000Z",
				endedAt: "2026-12-07T14:14:12.000Z",
				durationMs: 3407,
			},
		],
	});
	expect(body.events).toHaveLength(2);
	// Codex's current branch comes from git; the repository has no commit, so
	// the branch recorded at the session's start is used.
	expect(body.branch).toBe("feature/codex");
});

it("claims the bot named by SPANTAIL_BOT_NAME on every request of the session", async () => {
	// One call more than a request carries, so the session takes two requests.
	const lines = Array.from({ length: RECORDS_PER_REQUEST + 1 }, (_, i) =>
		JSON.stringify({
			type: "assistant",
			timestamp: new Date(Date.UTC(2026, 5, 21, 10, 0, i)).toISOString(),
			requestId: `req_${i}`,
			message: { model: "claude-opus-4-8", usage: { input_tokens: 1 } },
		}),
	);
	const transcript = path.join(
		mkdtempSync(path.join(os.tmpdir(), "spantail-transcript-")),
		"t.jsonl",
	);
	writeFileSync(transcript, `${lines.join("\n")}\n`);
	const { ctx, calls } = hookContext({
		session_id: "sess-bot",
		transcript_path: transcript,
		cwd: repo(),
	});
	ctx.env.SPANTAIL_BOT_NAME = " release-bot ";
	expect(await runCli(["hook", "claude-code", "--sync"], ctx)).toBe(0);
	expect(calls).toHaveLength(2);
	for (const call of calls) {
		expect(call.body).toMatchObject({
			productSessionId: "sess-bot",
			botName: "release-bot",
		});
	}
});

it("claims no bot when SPANTAIL_BOT_NAME is empty, and drops optional facts the server would refuse", async () => {
	const codex = hookContext({ session_id: "cx-2", cwd: repo() });
	codex.ctx.env.CODEX_HOME = codex.ctx.homeDir;
	codex.ctx.env.SPANTAIL_BOT_NAME = "  ";
	writeFileSync(
		path.join(codex.ctx.homeDir ?? "", "session_index.jsonl"),
		`${JSON.stringify({ id: "cx-2", thread_name: "x".repeat(2001) })}\n`,
	);
	expect(await runCli(["hook", "codex", "--sync"], codex.ctx)).toBe(0);
	const body = codex.calls[0]?.body as Record<string, unknown>;
	expect(body).not.toHaveProperty("botName");
	expect(body).not.toHaveProperty("title");

	const transcript = path.join(
		mkdtempSync(path.join(os.tmpdir(), "spantail-transcript-")),
		"t.jsonl",
	);
	writeFileSync(
		transcript,
		`${JSON.stringify({
			type: "assistant",
			timestamp: "2026-06-21T10:00:00.000Z",
			gitBranch: "b".repeat(201),
			requestId: "req_1",
			message: { model: "claude-opus-4-8", usage: { input_tokens: 1 } },
		})}\n`,
	);
	const claude = hookContext({
		session_id: "sess-2",
		transcript_path: transcript,
		cwd: repo(),
	});
	expect(await runCli(["hook", "claude-code", "--sync"], claude.ctx)).toBe(0);
	const claudeBody = claude.calls[0]?.body as Record<string, unknown>;
	expect(claudeBody).not.toHaveProperty("branch");
	expect(claudeBody.events).toHaveLength(1);

	const named = hookContext({ session_id: "cx-3", cwd: repo() });
	named.ctx.env.SPANTAIL_BOT_NAME = "b".repeat(101);
	expect(await runCli(["hook", "codex", "--sync"], named.ctx)).toBe(0);
	expect(named.calls[0]?.body).not.toHaveProperty("botName");
	named.ctx.env.SPANTAIL_BOT_NAME = "triage-bot";
	expect(await runCli(["hook", "codex", "--sync"], named.ctx)).toBe(0);
	expect(named.calls[1]?.body).toMatchObject({ botName: "triage-bot" });
});

it("never fails the agent, even when Spantail rejects the request", async () => {
	const { ctx, stderr } = hookContext({ session_id: "s", cwd: repo() });
	ctx.fetch = (async () =>
		new Response(
			JSON.stringify({ error: { code: "unauthorized", message: "nope" } }),
			{ status: 401 },
		)) as typeof fetch;
	expect(await runCli(["hook", "claude-code", "--sync"], ctx)).toBe(0);
	expect(stderr.text()).toContain("nope");
});

describe("sending only what was not sent yet", () => {
	interface Body {
		title?: string;
		events?: { requestId: string; timestamp: string }[];
		turns?: { startedAt: string }[];
	}

	const callLine = (index: number, id = `req_${index}`) =>
		`${JSON.stringify({
			type: "assistant",
			timestamp: new Date(Date.UTC(2026, 5, 21) + index * 1000).toISOString(),
			requestId: id,
			message: { model: "claude-opus-4-8", usage: { output_tokens: 1 } },
		})}\n`;

	const codexLine = (index: number) =>
		`${JSON.stringify({
			type: "token_usage_record",
			timestamp: new Date(Date.UTC(2026, 5, 21) + index * 1000).toISOString(),
			payload: {
				response_id: `resp_${index}`,
				model: "gpt-6.2",
				usage: { input_tokens: 3, output_tokens: 1 },
			},
		})}\n`;

	const range = (from: number, to: number) =>
		Array.from({ length: to - from }, (_, i) => from + i);

	/** A signed-in device with one session, whose hooks a test runs. */
	function session(
		product: "claude-code" | "codex",
		lines: string[],
		sessionId = "sess-1",
	) {
		const transcript = path.join(
			mkdtempSync(path.join(os.tmpdir(), "spantail-transcript-")),
			"t.jsonl",
		);
		writeFileSync(transcript, lines.join(""));
		const test = hookContext({});
		test.ctx.env.CODEX_HOME = test.ctx.homeDir;
		const cwd = repo();
		const accepted = test.ctx.fetch as typeof fetch;
		const bodies = () => test.calls.map((call) => call.body as Body);
		return {
			...test,
			transcript,
			append: (line: string) => appendFileSync(transcript, line),
			stateDir: path.join(test.configDir, "hook-state"),
			/** Runs one hook and returns the requests it made. */
			async hook(payload: object = { hook_event_name: "Stop" }) {
				const before = test.calls.length;
				test.ctx.readStdin = async () =>
					JSON.stringify({
						session_id: sessionId,
						transcript_path: transcript,
						cwd,
						...payload,
					});
				expect(await runCli(["hook", product, "--sync"], test.ctx)).toBe(0);
				return bodies().slice(before);
			},
			/** Rejects every request after the next `count`. */
			failAfter(count: number) {
				let left = count;
				test.ctx.fetch = (async (...args: Parameters<typeof fetch>) =>
					left-- > 0
						? accepted(...args)
						: new Response(
								JSON.stringify({
									error: { code: "internal", message: "D1\nis down" },
								}),
								{ status: 500 },
							)) as typeof fetch;
			},
			recover() {
				test.ctx.fetch = accepted;
			},
		};
	}

	const ids = (bodies: Body[]) =>
		bodies.flatMap((body) => (body.events ?? []).map((e) => e.requestId));
	const requestIds = (from: number, to: number) =>
		range(from, to).map((i) => `req_${i}`);

	it("sends a session of 5,000 calls in small requests, then only its new calls", async () => {
		const s = session(
			"claude-code",
			range(0, 5000).map((i) => callLine(i)),
		);
		const first = await s.hook();
		expect(first).toHaveLength(Math.ceil(5000 / RECORDS_PER_REQUEST));
		for (const body of first) {
			expect(body.events?.length).toBeLessThanOrEqual(RECORDS_PER_REQUEST);
		}
		expect(ids(first)).toEqual(requestIds(0, 5000));

		s.append(callLine(5000));
		s.append(callLine(5001));
		const second = await s.hook();
		expect(second).toHaveLength(1);
		expect(ids(second)).toEqual(["req_5000", "req_5001"]);

		// Nothing new: the facts still go, as a title can change without a call.
		s.append(`${JSON.stringify({ type: "custom-title", customTitle: "T" })}\n`);
		const third = await s.hook();
		expect(third).toHaveLength(1);
		expect(third[0]).toMatchObject({ title: "T" });
		expect(third[0]).not.toHaveProperty("events");
	});

	it("stops at the first request that fails, and continues from there", async () => {
		const total = RECORDS_PER_REQUEST * 3 + 10;
		const s = session(
			"claude-code",
			range(0, total).map((i) => callLine(i)),
		);
		s.failAfter(2);
		expect(ids(await s.hook())).toEqual(requestIds(0, RECORDS_PER_REQUEST * 2));
		const signin = loadSignin(s.configDir);
		if (!signin) throw new Error("not signed in");
		expect(loadLastSend(s.configDir, signin, "claude-code")).toMatchObject({
			error: "D1 is down (500)",
		});

		s.recover();
		s.append(callLine(total));
		expect(ids(await s.hook())).toEqual(
			requestIds(RECORDS_PER_REQUEST * 2, total + 1),
		);
		const last = loadLastSend(s.configDir, signin, "claude-code");
		expect(last).not.toBeNull();
		expect(last).not.toHaveProperty("error");
	});

	it("sends everything when the session ends, and when it goes on after that", async () => {
		const s = session(
			"claude-code",
			range(0, 3).map((i) => callLine(i)),
		);
		await s.hook();
		expect(ids(await s.hook())).toEqual([]);
		expect(ids(await s.hook({ hook_event_name: "SessionEnd" }))).toEqual(
			requestIds(0, 3),
		);
		// Nothing of the ended session stays on the device.
		expect(readdirSync(s.stateDir)).toEqual(["last-send-claude-code.json"]);
		s.append(callLine(3));
		expect(ids(await s.hook())).toEqual(requestIds(0, 4));
		expect(ids(await s.hook())).toEqual([]);
	});

	it("sends a resumed Codex session in full, oldest first with its turns", async () => {
		const turn = (completed: number) =>
			`${JSON.stringify({
				type: "event_msg",
				payload: {
					type: "task_complete",
					started_at: Date.UTC(2026, 5, 21) / 1000,
					completed_at: Date.UTC(2026, 5, 21) / 1000 + completed,
					duration_ms: 1000,
				},
			})}\n`;
		const s = session("codex", [
			...range(0, RECORDS_PER_REQUEST).map(codexLine),
			turn(RECORDS_PER_REQUEST),
		]);
		const first = await s.hook();
		expect(first.map((body) => body.events?.length ?? 0)).toEqual([
			RECORDS_PER_REQUEST,
			0,
		]);
		expect(first[1]?.turns).toHaveLength(1);

		const start = { hook_event_name: "SessionStart" };
		expect(ids(await s.hook({ ...start, source: "compact" }))).toEqual([]);
		expect(ids(await s.hook({ ...start, source: "resume" }))).toHaveLength(
			RECORDS_PER_REQUEST,
		);
		s.append(codexLine(RECORDS_PER_REQUEST + 1));
		expect(ids(await s.hook())).toEqual([`resp_${RECORDS_PER_REQUEST + 1}`]);
	});

	it("sends everything again when a call with an earlier time was written late", async () => {
		const s = session("claude-code", [callLine(0), callLine(2)]);
		await s.hook();
		s.append(callLine(1));
		expect(ids(await s.hook())).toEqual(requestIds(0, 3));
	});

	it("does not let a call the server would refuse hold back the others", async () => {
		const s = session("claude-code", [
			callLine(0),
			callLine(1, "otel:1"),
			callLine(2),
		]);
		expect(ids(await s.hook())).toEqual(["req_0", "req_2"]);
	});

	it("starts over under another sign-in", async () => {
		const s = session("claude-code", [callLine(0), callLine(1)]);
		await s.hook();
		const signin = loadSignin(s.configDir);
		if (!signin) throw new Error("not signed in");
		const other = { ...signin, ingestToken: "spantail_uit_other" };
		saveSignin(s.configDir, other);
		expect(loadLastSend(s.configDir, other, "claude-code")).toBeNull();
		expect(ids(await s.hook())).toEqual(requestIds(0, 2));
		saveSignin(s.configDir, {
			...other,
			baseUrl: "https://other.example.com",
		});
		expect(ids(await s.hook())).toEqual(requestIds(0, 2));
	});

	it("keeps a usable position when hooks of one session run at once", async () => {
		const total = RECORDS_PER_REQUEST * 2 + 5;
		const s = session(
			"claude-code",
			range(0, total).map((i) => callLine(i)),
		);
		await Promise.all([s.hook(), s.hook(), s.hook()]);
		expect(new Set(ids(s.calls.map((c) => c.body as Body))).size).toBe(total);
		s.append(callLine(total));
		expect(ids(await s.hook())).toEqual([`req_${total}`]);
	});

	it("keeps no content or credential, drops old positions, and survives a broken one", async () => {
		const s = session("claude-code", [
			`${JSON.stringify({ type: "custom-title", customTitle: "Secret plan" })}\n`,
			callLine(0),
		]);
		await s.hook();
		const files = readdirSync(s.stateDir).map((f) => path.join(s.stateDir, f));
		expect(files).toHaveLength(2);
		for (const file of files) {
			const text = readFileSync(file, "utf8");
			expect(text).not.toMatch(/Secret plan|spantail_uit|spantail_dat/);
			expect(statSync(file).mode & 0o777).toBe(0o600);
		}

		const position = files.find((f) => path.basename(f).startsWith("session-"));
		if (!position) throw new Error("no position");
		writeFileSync(position, "{");
		expect(ids(await s.hook())).toEqual(["req_0"]);

		const old = path.join(s.stateDir, "session-claude-code-old.json");
		writeFileSync(old, "{}");
		const longAgo = Date.now() / 1000 - 31 * 24 * 60 * 60;
		utimesSync(old, longAgo, longAgo);
		await s.hook();
		expect(existsSync(old)).toBe(false);
		expect(existsSync(position)).toBe(true);
	});
});
