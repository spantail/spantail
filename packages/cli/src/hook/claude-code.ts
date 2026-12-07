import { readFileSync } from "node:fs";

import type { AgentSessionIngestInput } from "@spantail/core";

import { count, isoTime, obj, readJsonl, str } from "./jsonl";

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
 * Reads a Claude Code transcript: one model call per `requestId` (a message
 * is written over several lines that repeat its usage), keyed like Claude
 * Code's OTel `request_id` so both paths merge; the session's start and end;
 * the last branch; the session's name (`/rename`, else the name Claude Code
 * gave it), else its plan's title; the pull requests it touched; and the
 * account uuid. A call without a request id cannot be matched with its OTel
 * event, so it is left out rather than counted twice.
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
			case "assistant": {
				branch = str(record.gitBranch) ?? branch;
				const message = obj(record.message);
				const requestId = str(record.requestId);
				const model = str(message.model);
				const usage = obj(message.usage);
				if (!requestId || !time || !model || model === "<synthetic>") break;
				const known = calls.get(requestId);
				if (known) {
					if (time < known.timestamp) known.timestamp = time;
					break;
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
				break;
			}
		}
	}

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
