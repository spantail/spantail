import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { expect, it } from "vitest";

import { readClaudeTranscript } from "./claude-code";
import { readCodexSession, readCodexTitle } from "./codex";

const fixture = (name: string) =>
	path.join(import.meta.dirname, "__fixtures__", name);

it("re-reads a Claude Code transcript into one call per request id", () => {
	const facts = readClaudeTranscript(fixture("claude-transcript.jsonl"));
	// msg_A is written over two lines with the same request id: counted once.
	// The sidechain call has no request id, so it cannot be matched with its
	// OTel event and is left out.
	expect(facts.events.map((e) => e.requestId)).toEqual(["req_011", "req_012"]);
	expect(facts.events[0]).toEqual({
		requestId: "req_011",
		timestamp: "2026-06-21T11:16:15.122Z",
		model: "claude-opus-4-8",
		inputTokens: 131,
		outputTokens: 323,
		cacheReadTokens: 143677,
		cacheCreationTokens: 777,
		appVersion: "2.1.201",
	});
	expect(facts.startedAt).toBe("2026-06-21T10:52:36.463Z");
	expect(facts.endedAt).toBe("2026-06-21T11:20:00.000Z");
	expect(facts.branch).toBe("feature/auth-refactor");
	expect(facts.refs).toEqual(["github:acme/site#128", "github:acme/site#129"]);
	expect(facts.accountId).toBe("00000000-0000-4000-8000-0000000000aa");
	// The name Claude Code gave the session wins over the plan's title.
	expect(facts.title).toBe("Refactor the auth flow");
});

it("falls back to a renamed title, then the plan's heading", () => {
	const dir = mkdtempSync(path.join(os.tmpdir(), "spantail-transcript-"));
	const plan = path.join(dir, "plan.md");
	writeFileSync(plan, "\n# Ship the login page\n\nDetails\n");
	const transcript = path.join(dir, "t.jsonl");
	const attachment = JSON.stringify({
		type: "attachment",
		attachment: { type: "plan_mode", planFilePath: plan },
	});
	writeFileSync(transcript, `${attachment}\n`);
	expect(readClaudeTranscript(transcript).title).toBe("Ship the login page");

	const renamed = JSON.stringify({
		type: "custom-title",
		customTitle: "Login",
	});
	const named = JSON.stringify({ type: "ai-title", aiTitle: "Auto" });
	writeFileSync(transcript, `${attachment}\n${named}\n${renamed}\n`);
	expect(readClaudeTranscript(transcript).title).toBe("Login");
});

it("re-reads a Codex session file in disjoint token buckets", () => {
	const facts = readCodexSession(fixture("codex-rollout.jsonl"));
	expect(facts.sessionId).toBe("cx-1");
	expect(facts.accountId).toBe("acct-9");
	expect(facts.plan).toBe("pro");
	expect(facts.repositoryUrl).toBe("git@github.com:acme/site.git");
	expect(facts.branch).toBe("feature/codex");
	expect(facts.startedAt).toBe("2026-12-07T14:14:09.295Z");
	expect(facts.events).toEqual([
		{
			requestId: "resp_1",
			timestamp: "2026-12-07T14:14:12.757Z",
			model: "gpt-6.2-sol",
			inputTokens: 21638 - 13696,
			outputTokens: 5,
			cacheReadTokens: 13696,
			cacheCreationTokens: 0,
			appVersion: "0.174.0",
		},
		// A cached count above the input count floors the input at 0.
		expect.objectContaining({ requestId: "resp_2", inputTokens: 0 }),
	]);
	// Only completed turns count; the running one is counted once it ends.
	expect(facts.turns).toEqual([
		{
			startedAt: "2026-12-07T14:14:09.000Z",
			endedAt: "2026-12-07T14:14:12.000Z",
			durationMs: 3407,
		},
	]);
});

it("reads a Codex conversation's latest name from its index", () => {
	const dir = mkdtempSync(path.join(os.tmpdir(), "spantail-codex-"));
	writeFileSync(
		path.join(dir, "session_index.jsonl"),
		[
			{ id: "cx-1", thread_name: "First name" },
			{ id: "other", thread_name: "Not this" },
			{ id: "cx-1", thread_name: "Renamed" },
		]
			.map((e) => JSON.stringify(e))
			.join("\n"),
	);
	expect(readCodexTitle(dir, "cx-1")).toBe("Renamed");
	expect(readCodexTitle(dir, "missing")).toBeUndefined();
});
