import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { MAX_RECORDS_PER_EXPORT } from "@spantail/core";
import { expect, it } from "vitest";

import { runCli } from "../cli";
import { saveSignin } from "../signin-credentials";
import { createTestContext, fakeApi } from "../test-helpers";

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

it("does nothing, quietly, on a machine that is not signed in", async () => {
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
	const lines = Array.from({ length: MAX_RECORDS_PER_EXPORT + 1 }, (_, i) =>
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
