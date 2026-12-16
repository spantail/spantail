import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import type { AgentSessionIngestInput } from "../web/core";

import { count, isoTime, obj, type Record_, readJsonl, str } from "./jsonl";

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
	call: { requestId: unknown; model: unknown; usage: unknown },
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
		...(version ? { appVersion: version.slice(0, 100) } : {}),
	});
}

/** Adds the model call an `assistant` line of a transcript records. */
function addAssistantCall(
	calls: Map<string, IngestEvent>,
	record: Record_,
): void {
	const { model, usage } = obj(record.message);
	addCall(calls, record, { requestId: record.requestId, model, usage });
}

/**
 * Adds the model calls Claude Code makes outside any conversation (compacting
 * one). Each is a chain of lines linked by `parentUuid`: what was sent, which
 * names the model, and what came back, with the request id and the usage.
 */
function addStandaloneCalls(
	calls: Map<string, IngestEvent>,
	file: string,
): void {
	const models = new Map<unknown, unknown>();
	for (const record of readJsonl(file)) {
		const { sent, came } = obj(record.attachment);
		const model = sent ? obj(sent).model : models.get(record.parentUuid);
		models.set(record.uuid, model);
		if (!came) continue;
		const { requestId, usage } = obj(came);
		addCall(calls, record, { requestId, model, usage });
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
				if (record.type === "assistant") addAssistantCall(calls, record);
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
 */
export function readClaudeTranscript(file: string): ClaudeTranscriptFacts {
	const records = readJsonl(file);
	const calls = new Map<string, IngestEvent>();
	const times: string[] = [];
	const refs = new Set<string>();
	let branch: string | undefined;
	let customTitle: string | undefined;
	let aiTitle: string | undefined;
	let planFile: string | undefined;
	let accountId: string | undefined;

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
				branch = str(record.gitBranch) ?? branch;
				addAssistantCall(calls, record);
				break;
		}
	}
	addSubagentCalls(calls, file);

	times.sort();
	const title = customTitle ?? aiTitle ?? (planFile && planTitle(planFile));
	return {
		events: [...calls.values()],
		startedAt: times[0],
		endedAt: times.at(-1),
		branch,
		title: title || undefined,
		refs: [...refs].slice(0, 20),
		accountId,
	};
}
