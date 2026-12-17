import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import type { AgentSessionIngestInput } from "../web/core";

import {
	count,
	isoTime,
	obj,
	optionalCount,
	type Record_,
	readJsonl,
	setting,
	str,
} from "./jsonl";

type IngestEvent = NonNullable<AgentSessionIngestInput["events"]>[number];

/** What the re-read of a Claude Code transcript finds; content is never read. */
export interface ClaudeTranscriptFacts {
	events: IngestEvent[];
	startedAt?: string;
	endedAt?: string;
	branch?: string;
	title?: string;
	refs: string[];
	accountId?: string;
}

/** The first heading of a plan file, or its first non-empty line. */
function planTitle(file: string): string | undefined {
	let text: string;
	try {
		text = readFileSync(file, "utf8");
	} catch {
		return undefined;
	}
	const lines = text.split("\n");
	const heading = lines.find((line) => line.startsWith("# "));
	const title = heading
		? heading.replace(/^#\s*/, "")
		: lines.find((line) => line.trim() !== "");
	return title?.trim() || undefined;
}

/**
 * Adds a model call, one per request id (a message is written over several
 * lines that repeat its usage). A call without a request id cannot be matched
 * with its OTel event, so it is left out rather than counted twice.
 */
function addCall(
	calls: Map<string, IngestEvent>,
	record: Record_,
	call: {
		requestId: unknown;
		model: unknown;
		effort: unknown;
		usage: unknown;
	},
): void {
	const time = isoTime(record.timestamp);
	const requestId = str(call.requestId);
	const model = str(call.model);
	const usage = obj(call.usage);
	if (!requestId || !time || !model || model === "<synthetic>") return;
	const known = calls.get(requestId);
	if (known) {
		if (time < known.timestamp) known.timestamp = time;
		return;
	}
	const version = str(record.version);
	calls.set(requestId, {
		requestId: requestId.slice(0, 200),
		timestamp: time,
		model: model.slice(0, 200),
		inputTokens: count(usage.input_tokens),
		outputTokens: count(usage.output_tokens),
		cacheReadTokens: count(usage.cache_read_input_tokens),
		cacheCreationTokens: count(usage.cache_creation_input_tokens),
		reasoningOutputTokens: optionalCount(
			obj(usage.output_tokens_details).thinking_tokens,
		),
		effort: setting(call.effort),
		serviceTier: setting(usage.service_tier),
		speed: setting(usage.speed),
		subagentId: setting(record.agentId, 200),
		...(version ? { appVersion: version.slice(0, 100) } : {}),
	});
}

/**
 * Whether an `assistant` line was copied into a fork: Claude Code then names
 * the session that made the call. Versions that do not leave a copy
 * indistinguishable from the session's own call.
 */
function isCopied(record: Record_, sessionId: string): boolean {
	const madeBy = str(record.requestSessionId);
	return madeBy !== undefined && madeBy !== sessionId;
}

/** Adds the model call an `assistant` line of a transcript records. */
function addAssistantCall(
	calls: Map<string, IngestEvent>,
	record: Record_,
): void {
	const { model, usage } = obj(record.message);
	const { requestId, effort } = record;
	addCall(calls, record, { requestId, model, effort, usage });
}

/**
 * Adds the model calls Claude Code makes outside any conversation (compacting
 * one). Each is a chain of lines linked by `parentUuid`: what was sent, which
 * names the model and the effort, and what came back, with the request id and the usage.
 */
function addStandaloneCalls(
	calls: Map<string, IngestEvent>,
	file: string,
): void {
	const requests = new Map<unknown, { model?: unknown; effort?: unknown }>();
	for (const record of readJsonl(file)) {
		const { sent, came } = obj(record.attachment);
		const { model, effort } = sent
			? {
					model: obj(sent).model,
					effort: obj(obj(sent).output_config).effort,
				}
			: (requests.get(record.parentUuid) ?? {});
		requests.set(record.uuid, { model, effort });
		if (!came) continue;
		const { requestId, usage } = obj(came);
		addCall(calls, record, { requestId, model, effort, usage });
	}
}

/**
 * Adds the model calls the transcript itself does not hold. Claude Code keeps
 * them in the session's folder next to it, `<session id>/subagents/`: one
 * transcript per subagent (those subagents start included), and the calls made
 * outside any conversation in `model-calls/calls.jsonl.record`. Only the calls
 * are taken: the session's other facts are the main transcript's.
 */
function addSubagentCalls(
	calls: Map<string, IngestEvent>,
	transcript: string,
	sessionId: string,
): void {
	const dir = path.join(transcript.replace(/\.jsonl$/, ""), "subagents");
	let files: string[];
	try {
		files = readdirSync(dir, { recursive: true, encoding: "utf8" });
	} catch {
		return; // The session started no subagent.
	}
	for (const name of files) {
		const file = path.join(dir, name);
		if (path.basename(name) === "calls.jsonl.record") {
			addStandaloneCalls(calls, file);
		} else if (/^agent-.*\.jsonl$/.test(path.basename(name))) {
			for (const record of readJsonl(file)) {
				if (record.type === "assistant" && !isCopied(record, sessionId)) {
					addAssistantCall(calls, record);
				}
			}
		}
	}
}

/**
 * Reads a Claude Code transcript, and the calls its subagents made: the model
 * calls, keyed like Claude Code's OTel `request_id` so both paths merge; the
 * session's start and end; the last branch; the session's name (`/rename`,
 * else the name Claude Code gave it), else its plan's title; the pull requests
 * it touched; and the account uuid.
 *
 * A fork (`--fork-session`, `/branch`) starts as a copy of another session's
 * transcript under its own session id, the model calls included. Those calls,
 * their times, and their branch stay with the session that made them; the name
 * and the pull requests the copy carries are kept, as the fork goes on with
 * that work.
 */
export function readClaudeTranscript(
	file: string,
	sessionId: string,
): ClaudeTranscriptFacts {
	const records = readJsonl(file);
	const calls = new Map<string, IngestEvent>();
	const times: string[] = [];
	const refs = new Set<string>();
	let branch: string | undefined;
	let customTitle: string | undefined;
	let aiTitle: string | undefined;
	let planFile: string | undefined;
	let accountId: string | undefined;
	let forked = false;

	for (const record of records) {
		const time = isoTime(record.timestamp);
		if (time) times.push(time);
		accountId ??= str(record.accountUuid);
		switch (record.type) {
			case "custom-title":
				customTitle = str(record.customTitle) ?? customTitle;
				break;
			case "ai-title":
				aiTitle = str(record.aiTitle) ?? aiTitle;
				break;
			case "attachment":
				planFile = str(obj(record.attachment).planFilePath) ?? planFile;
				break;
			case "pr-link": {
				const repo = str(record.prRepository);
				const number = record.prNumber;
				if (
					repo &&
					(typeof number === "number" || typeof number === "string")
				) {
					refs.add(`github:${repo}#${number}`.slice(0, 200));
				}
				break;
			}
			case "assistant":
				if (isCopied(record, sessionId)) {
					forked = true;
					break;
				}
				branch = str(record.gitBranch) ?? branch;
				addAssistantCall(calls, record);
				break;
		}
	}
	addSubagentCalls(calls, file, sessionId);

	times.sort();
	const events = [...calls.values()];
	// Other copied lines are not marked, so a fork starts at its first own call
	// (as in OTel), and has no time to report before it.
	const startedAt = forked
		? events.map((event) => event.timestamp).sort()[0]
		: times[0];
	const title = customTitle ?? aiTitle ?? (planFile && planTitle(planFile));
	return {
		events,
		startedAt,
		endedAt: startedAt && times.at(-1),
		branch,
		title: title || undefined,
		refs: [...refs].slice(0, 20),
		accountId,
	};
}
