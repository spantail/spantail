import { readdirSync } from "node:fs";
import path from "node:path";

import type { AgentSessionIngestInput } from "../web/core";

import {
	count,
	isoTime,
	obj,
	optionalCount,
	readFirstJson,
	readJsonl,
	setting,
	str,
} from "./jsonl";

type IngestEvent = NonNullable<AgentSessionIngestInput["events"]>[number];
type IngestTurn = NonNullable<AgentSessionIngestInput["turns"]>[number];

/** What the re-read of a Codex session file finds; content is never read. */
export interface CodexSessionFacts {
	sessionId?: string;
	events: IngestEvent[];
	turns: IngestTurn[];
	startedAt?: string;
	repositoryUrl?: string;
	branch?: string;
	accountId?: string;
	plan?: string;
}

const MAX_TURN_MS = 24 * 60 * 60 * 1000;

/** Codex's unix-second times, as ISO timestamps. */
function fromSeconds(value: unknown): string | undefined {
	return typeof value === "number" && Number.isFinite(value) && value > 0
		? new Date(value * 1000).toISOString()
		: undefined;
}

/**
 * Reads a Codex session file (its rollout, the hooks' `transcript_path`): one
 * model call per `token_usage_record`, keyed by its `response_id`, in
 * Spantail's disjoint buckets (Codex counts cached and cache-write tokens
 * inside its input), with the effort of its turn and the service tier the
 * session was set to at that point; each completed turn with Codex's own duration; the
 * repository and branch it recorded at the start; and the account id and
 * plan. A subagent's file starts with a copy of what came before it in the
 * session that started it: the first record is its own, and the copied turns
 * and settings are not.
 */
export function readCodexSession(file: string): CodexSessionFacts {
	const facts: CodexSessionFacts = { events: [], turns: [] };
	const turnStarts = new Map<string, unknown>();
	const seen = new Set<string>();
	const turnEfforts = new Map<unknown, unknown>();
	let serviceTier: unknown;
	let appVersion: string | undefined;

	for (const record of readJsonl(file)) {
		const payload = obj(record.payload);
		if (record.type === "session_meta") {
			facts.sessionId ??= str(payload.id);
			facts.startedAt ??= isoTime(payload.timestamp);
			facts.accountId ??= str(payload.creator_account_id);
			appVersion ??= str(payload.cli_version);
			const git = obj(payload.git);
			facts.repositoryUrl ??= str(git.repository_url);
			facts.branch ??= str(git.branch);
			continue;
		}
		if (record.type === "turn_context") {
			turnEfforts.set(payload.turn_id, payload.effort);
			continue;
		}
		if (record.type === "token_usage_record") {
			const requestId = str(payload.response_id);
			const model = str(payload.model);
			const time = isoTime(record.timestamp);
			if (!requestId || !model || !time || seen.has(requestId)) continue;
			seen.add(requestId);
			const usage = obj(payload.usage);
			const cached = count(usage.cached_input_tokens);
			const cacheWrite = count(usage.cache_write_input_tokens);
			facts.events.push({
				requestId: requestId.slice(0, 200),
				timestamp: time,
				model: model.slice(0, 200),
				inputTokens: Math.max(
					0,
					count(usage.input_tokens) - cached - cacheWrite,
				),
				outputTokens: count(usage.output_tokens),
				cacheReadTokens: cached,
				cacheCreationTokens: cacheWrite,
				reasoningOutputTokens: optionalCount(usage.reasoning_output_tokens),
				effort: setting(turnEfforts.get(payload.turn_id)),
				serviceTier: setting(serviceTier),
				...(appVersion ? { appVersion: appVersion.slice(0, 100) } : {}),
			});
			continue;
		}
		if (record.type !== "event_msg") continue;
		if (payload.type === "thread_settings_applied") {
			if (payload.thread_id === facts.sessionId) {
				serviceTier = obj(payload.thread_settings).service_tier;
			}
		} else if (payload.type === "task_started") {
			const turnId = str(payload.turn_id);
			if (turnId) turnStarts.set(turnId, payload.started_at);
		} else if (payload.type === "task_complete") {
			const turnId = str(payload.turn_id);
			const startedAt = fromSeconds(
				payload.started_at ?? (turnId ? turnStarts.get(turnId) : undefined),
			);
			const endedAt =
				fromSeconds(payload.completed_at) ?? isoTime(record.timestamp);
			const durationMs = payload.duration_ms;
			if (
				startedAt &&
				endedAt &&
				startedAt <= endedAt &&
				typeof durationMs === "number" &&
				Number.isInteger(durationMs) &&
				durationMs >= 0 &&
				durationMs <= MAX_TURN_MS
			) {
				facts.turns.push({ startedAt, endedAt, durationMs });
			}
		} else if (payload.type === "token_count") {
			facts.plan = str(obj(payload.rate_limits).plan_type) ?? facts.plan;
		}
	}
	return facts;
}

/**
 * The session files of a session's subagents, at every depth, oldest first.
 * Each names its top-level session (`session_id`) in its first record. Codex
 * files sessions by the day they started (`sessions/YYYY/MM/DD`), so only the
 * days from the top-level session's own on are read.
 */
export function findCodexSubagents(
	topLevelFile: string,
	topLevelSessionId: string,
): string[] {
	const root = path.resolve(path.dirname(topLevelFile), "../../..");
	const firstDay = path.relative(root, path.dirname(topLevelFile));
	// Not where Codex keeps its sessions: nothing next to it is known to be one.
	if (!/^\d{4}.\d{2}.\d{2}$/.test(firstDay)) return [];
	let files: string[];
	try {
		files = readdirSync(root, { recursive: true, encoding: "utf8" });
	} catch {
		return [];
	}
	return files
		.filter((file) => file.endsWith(".jsonl") && file >= firstDay)
		.sort()
		.map((file) => path.join(root, file))
		.filter((file) => {
			const first = readFirstJson(file);
			const meta = obj(first?.payload);
			return (
				first?.type === "session_meta" &&
				meta.session_id === topLevelSessionId &&
				meta.id !== topLevelSessionId
			);
		});
}

/**
 * The conversation's name in Codex (`session_index.jsonl` in Codex's home),
 * when it has one; the latest entry for the session wins.
 */
export function readCodexTitle(
	codexHome: string,
	sessionId: string,
): string | undefined {
	let title: string | undefined;
	for (const entry of readJsonl(path.join(codexHome, "session_index.jsonl"))) {
		if (entry.id === sessionId) title = str(entry.thread_name) ?? title;
	}
	return title;
}
