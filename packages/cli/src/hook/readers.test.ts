import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { expect, it } from "vitest";

import { readClaudeTranscript } from "./claude-code";
import { readCodexSession, readCodexTitle } from "./codex";

const fixture = (name: string) =>
	path.join(import.meta.dirname, "__fixtures__", name);

it("re-reads a Claude Code transcript into one call per request id", () => {
	const facts = readClaudeTranscript(
		fixture("claude-transcript.jsonl"),
		"sess-1",
	);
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
		// This version's transcript said nothing of the other facts.
		serviceTier: "standard",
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

/** A model call's line in a Claude Code transcript. */
const callLine = (
	requestId: string,
	timestamp: string,
	extra: Record<string, unknown> = {},
) => ({
	type: "assistant",
	sessionId: "sess-1",
	timestamp,
	gitBranch: "main",
	version: "2.1.347",
	requestId,
	message: {
		model: "claude-opus-5-5",
		usage: { input_tokens: 10, output_tokens: 2 },
	},
	...extra,
});

/** Writes a session's record files, relative to a new projects directory. */
function writeRecords(files: Record<string, object[]>): string {
	const dir = mkdtempSync(path.join(os.tmpdir(), "spantail-transcript-"));
	for (const [name, records] of Object.entries(files)) {
		const file = path.join(dir, name);
		mkdirSync(path.dirname(file), { recursive: true });
		writeFileSync(file, records.map((r) => `${JSON.stringify(r)}\n`).join(""));
	}
	return path.join(dir, "sess-1.jsonl");
}

it("adds the model calls of a Claude Code session's subagents and compactions", () => {
	const compaction = (uuid: string, model: string, requestId: string) => [
		{
			type: "attachment",
			uuid: `${uuid}-sent`,
			parentUuid: null,
			timestamp: "2026-06-21T10:20:00.000Z",
			attachment: {
				type: "model_call",
				source: "compact",
				sent: { model, output_config: { effort: "medium" } },
			},
		},
		{ type: "user", uuid: `${uuid}-user`, parentUuid: `${uuid}-sent` },
		{
			type: "attachment",
			uuid: `${uuid}-came`,
			parentUuid: `${uuid}-user`,
			timestamp: "2026-06-21T10:21:00.000Z",
			version: "2.1.347",
			attachment: {
				type: "model_call",
				source: "compact",
				came: {
					requestId,
					usage: {
						input_tokens: 5,
						output_tokens: 6,
						cache_read_input_tokens: 7,
						cache_creation_input_tokens: 8,
						output_tokens_details: { thinking_tokens: 4 },
						service_tier: "standard",
						speed: "standard",
					},
				},
			},
		},
	];
	const [sentA, userA, cameA] = compaction("a", "claude-opus-5-5", "req_ca");
	const [sentB, userB, cameB] = compaction("b", "claude-haiku-5-5", "req_cb");
	const transcript = writeRecords({
		"sess-1.jsonl": [
			callLine("req_main", "2026-06-21T10:00:00.000Z"),
			{ type: "ai-title", aiTitle: "The session" },
		],
		"sess-1/subagents/agent-a1.jsonl": [
			// A subagent's other records are not the session's facts.
			{ type: "user", timestamp: "2026-06-21T09:00:00.000Z" },
			callLine("req_sub", "2026-06-21T10:01:00.000Z", { gitBranch: "wt" }),
			callLine("req_sub", "2026-06-21T10:01:01.000Z", { gitBranch: "wt" }),
			{ type: "ai-title", aiTitle: "The subagent" },
			{ type: "pr-link", prRepository: "acme/site", prNumber: 9 },
			{ type: "user", timestamp: "2026-06-21T12:00:00.000Z" },
		],
		"sess-1/subagents/agent-a1.meta.json": [{ agentType: "Explore" }],
		// A subagent of a subagent, and one in a folder of its own.
		"sess-1/subagents/agent-a2.jsonl": [
			callLine("req_nested", "2026-06-21T10:02:00.000Z"),
		],
		"sess-1/subagents/group/agent-a3.jsonl": [
			callLine("req_group", "2026-06-21T10:03:00.000Z"),
		],
		// Two compactions whose lines interleave.
		"sess-1/subagents/model-calls/calls.jsonl.record": [
			sentA,
			sentB,
			userA,
			userB,
			cameB,
			cameA,
		] as object[],
		// Another session's subagent.
		"sess-2/subagents/agent-a4.jsonl": [
			callLine("req_other", "2026-06-21T10:04:00.000Z"),
		],
	});

	const facts = readClaudeTranscript(transcript, "sess-1");
	expect(facts.events.map((e) => [e.requestId, e.model]).sort()).toEqual([
		["req_ca", "claude-opus-5-5"],
		["req_cb", "claude-haiku-5-5"],
		["req_group", "claude-opus-5-5"],
		["req_main", "claude-opus-5-5"],
		["req_nested", "claude-opus-5-5"],
		["req_sub", "claude-opus-5-5"],
	]);
	expect(facts.events.find((e) => e.requestId === "req_ca")).toEqual({
		requestId: "req_ca",
		timestamp: "2026-06-21T10:21:00.000Z",
		model: "claude-opus-5-5",
		inputTokens: 5,
		outputTokens: 6,
		cacheReadTokens: 7,
		cacheCreationTokens: 8,
		reasoningOutputTokens: 4,
		effort: "medium",
		serviceTier: "standard",
		speed: "standard",
		appVersion: "2.1.347",
	});
	expect(facts).toMatchObject({
		startedAt: "2026-06-21T10:00:00.000Z",
		endedAt: "2026-06-21T10:00:00.000Z",
		branch: "main",
		title: "The session",
		refs: [],
	});
});

it("reads what a Claude Code call says of itself, and leaves out the rest", () => {
	const facts = readClaudeTranscript(
		writeRecords({
			"sess-1.jsonl": [
				callLine("req_1", "2026-06-21T10:00:00.000Z", {
					effort: "xhigh",
					message: {
						model: "claude-opus-5-5",
						usage: {
							output_tokens: 30,
							output_tokens_details: { thinking_tokens: 0 },
							service_tier: "standard",
							speed: "fast",
						},
					},
				}),
				// A name too long to be one costs the fact, not the call.
				callLine("req_2", "2026-06-21T10:01:00.000Z", {
					effort: "x".repeat(51),
				}),
			],
			"sess-1/subagents/agent-a1.jsonl": [
				callLine("req_3", "2026-06-21T10:02:00.000Z", { agentId: "a1" }),
			],
		}),
		"sess-1",
	);
	expect(
		facts.events.map((e) => [
			e.requestId,
			e.reasoningOutputTokens,
			e.effort,
			e.serviceTier,
			e.speed,
			e.subagentId,
		]),
	).toEqual([
		["req_1", 0, "xhigh", "standard", "fast", undefined],
		["req_2", undefined, undefined, undefined, undefined, undefined],
		["req_3", undefined, undefined, undefined, undefined, "a1"],
	]);
});

it("reads a Codex call's effort from its turn and its tier from its own settings", () => {
	const settings = (threadId: string, tier?: string) => ({
		type: "event_msg",
		payload: {
			type: "thread_settings_applied",
			thread_id: threadId,
			thread_settings: { service_tier: tier },
		},
	});
	const turn = (id: string, effort: string) => ({
		type: "turn_context",
		payload: { turn_id: id, effort },
	});
	const usage = (id: string, turnId: string) => ({
		type: "token_usage_record",
		timestamp: "2026-12-07T14:14:12.757Z",
		payload: {
			turn_id: turnId,
			response_id: id,
			model: "gpt-6.1-sol",
			usage: { output_tokens: 5, reasoning_output_tokens: 3 },
		},
	});
	const file = writeRecords({
		"sess-1.jsonl": [
			{ type: "session_meta", payload: { id: "sub-1", session_id: "top" } },
			// Copied from the session that started the subagent.
			settings("top", "priority"),
			turn("t0", "max"),
			turn("t1", "high"),
			usage("resp_1", "t1"),
			settings("sub-1", "default"),
			usage("resp_2", "t1"),
			settings("sub-1", "priority"),
			turn("t2", "low"),
			usage("resp_3", "t2"),
			settings("sub-1"),
			usage("resp_4", "t2"),
		],
	});
	expect(
		readCodexSession(file).events.map((e) => [
			e.requestId,
			e.effort,
			e.serviceTier,
			e.reasoningOutputTokens,
		]),
	).toEqual([
		["resp_1", "high", undefined, 3],
		["resp_2", "high", "default", 3],
		["resp_3", "low", "priority", 3],
		["resp_4", "low", undefined, 3],
	]);
});

it("leaves the calls a forked Claude Code session copied to the sessions that made them", () => {
	// Claude Code names the session that made a copied call in
	// `requestSessionId`, and gives every copied line the fork's session id.
	const copied = (requestId: string, time: string, from: string) =>
		callLine(requestId, time, { requestSessionId: from, gitBranch: "old" });
	const inherited = [
		{ type: "custom-title", customTitle: "Login (Branch)" },
		{ type: "pr-link", prRepository: "acme/site", prNumber: 7 },
		{ type: "user", timestamp: "2026-06-20T09:00:00.000Z" },
		copied("req_1", "2026-06-20T09:00:01.000Z", "sess-0"),
	];

	// Its own call, and one its subagent made.
	const fork = readClaudeTranscript(
		writeRecords({
			"sess-1.jsonl": [
				...inherited,
				callLine("req_2", "2026-06-21T10:00:00.000Z"),
				{ type: "system", timestamp: "2026-06-21T10:05:00.000Z" },
			],
			"sess-1/subagents/agent-a1.jsonl": [
				// A subagent that starts from the fork's conversation.
				copied("req_1", "2026-06-20T09:00:01.000Z", "sess-0"),
				callLine("req_3", "2026-06-21T10:01:00.000Z"),
			],
		}),
		"sess-1",
	);
	expect(fork.events.map((e) => e.requestId)).toEqual(["req_2", "req_3"]);
	expect(fork).toMatchObject({
		// The copied lines before its first call do not move its start back.
		startedAt: "2026-06-21T10:00:00.000Z",
		endedAt: "2026-06-21T10:05:00.000Z",
		branch: "main",
		// What the fork goes on with stays.
		title: "Login (Branch)",
		refs: ["github:acme/site#7"],
	});

	// A fork of a fork: each copied call names the session that made it.
	const second = readClaudeTranscript(
		writeRecords({
			"sess-1.jsonl": [
				...inherited,
				copied("req_2", "2026-06-21T10:00:00.000Z", "sess-00"),
				callLine("req_4", "2026-06-22T10:00:00.000Z"),
			],
		}),
		"sess-1",
	);
	expect(second.events.map((e) => e.requestId)).toEqual(["req_4"]);
	expect(second.startedAt).toBe("2026-06-22T10:00:00.000Z");

	// A fork with no call of its own yet has no time or branch of its own.
	const unused = readClaudeTranscript(
		writeRecords({ "sess-1.jsonl": inherited }),
		"sess-1",
	);
	expect(unused.events).toEqual([]);
	expect(unused.startedAt).toBeUndefined();
	expect(unused.endedAt).toBeUndefined();
	expect(unused.branch).toBeUndefined();
});

it("keeps every call of a resumed Claude Code session", () => {
	const facts = readClaudeTranscript(
		writeRecords({
			"sess-1.jsonl": [
				{ type: "user", timestamp: "2026-06-20T09:00:00.000Z" },
				callLine("req_1", "2026-06-20T09:00:01.000Z"),
				// Resumed the next day, in the same file.
				callLine("req_2", "2026-06-21T10:00:00.000Z", {
					requestSessionId: "sess-1",
				}),
			],
		}),
		"sess-1",
	);
	expect(facts.events.map((e) => e.requestId)).toEqual(["req_1", "req_2"]);
	expect(facts.startedAt).toBe("2026-06-20T09:00:00.000Z");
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
	expect(readClaudeTranscript(transcript, "sess-1").title).toBe(
		"Ship the login page",
	);

	const renamed = JSON.stringify({
		type: "custom-title",
		customTitle: "Login",
	});
	const named = JSON.stringify({ type: "ai-title", aiTitle: "Auto" });
	writeFileSync(transcript, `${attachment}\n${named}\n${renamed}\n`);
	expect(readClaudeTranscript(transcript, "sess-1").title).toBe("Login");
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
			reasoningOutputTokens: 0,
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
