import { z } from "zod";

import {
	type AgentSessionBatch,
	agentSessionBranchesSchema,
	agentSessionRefsSchema,
	CODEX_OTEL_REQUEST_ID_PREFIX,
	MAX_AGENT_SESSION_TITLE_LENGTH,
	MAX_CALL_SETTING_LENGTH,
	MAX_RECORDS_PER_EXPORT,
} from "./agent-session";
import {
	type AgentProviderAccountFacts,
	agentSessionProductSchema,
} from "./ai-agent";
import { isTimestampInRange } from "./common";
import { normalizeRepositoryUrl } from "./github/repo";

/**
 * The agent-neutral ingest for what OpenTelemetry does not carry
 * (docs/data-model.md, Ingest paths): session facts from hooks, and model
 * calls re-read from the agent's local session record to fill in what did not
 * arrive. The schema is strict and holds no free-form content field, so
 * conversation text, tool input/output, and source code cannot be sent.
 */

/** Longest title accepted on the wire; a longer one is a malformed request. */
const MAX_TITLE_INPUT_LENGTH = 2000;

const timestampSchema = z.iso
	.datetime({ offset: true })
	.refine((v) => isTimestampInRange(v), "Timestamp out of range");

const tokenCountSchema = z.number().int().min(0).max(100_000_000);

/** A call's effort, service tier, or speed, in the product's own words. */
const callSettingSchema = z.string().min(1).max(MAX_CALL_SETTING_LENGTH);

/** One model call re-read from the agent's local session record. */
const agentSessionIngestEventSchema = z.strictObject({
	// The model call's id (Claude Code's transcript `requestId`, equal to the
	// OTel `request_id`; Codex's `response_id`); with the session, the
	// idempotency key. The prefix of provisional OTel-derived Codex calls is
	// reserved.
	requestId: z
		.string()
		.min(1)
		.max(200)
		.refine(
			(id) => !id.startsWith(CODEX_OTEL_REQUEST_ID_PREFIX),
			`requestId must not start with "${CODEX_OTEL_REQUEST_ID_PREFIX}"`,
		),
	timestamp: timestampSchema,
	model: z.string().min(1).max(200),
	inputTokens: tokenCountSchema,
	outputTokens: tokenCountSchema,
	cacheReadTokens: tokenCountSchema,
	cacheCreationTokens: tokenCountSchema,
	// Left out when the record does not say; see agentSessionCallSchema. How
	// long a call took is in no session record, so it is not accepted here.
	reasoningOutputTokens: tokenCountSchema.optional(),
	effort: callSettingSchema.optional(),
	serviceTier: callSettingSchema.optional(),
	speed: callSettingSchema.optional(),
	// Claude Code only: a Codex subagent is reported as a session.
	subagentId: z.string().min(1).max(200).optional(),
	appVersion: z.string().min(1).max(100).optional(),
});

/** A turn's longest plausible duration (one day). */
const MAX_TURN_DURATION_MS = 24 * 60 * 60 * 1000;

/**
 * One completed Codex turn, as its session file records it (`task_started`,
 * `task_complete` and its `duration_ms`). Its bounds are its idempotency key,
 * so a hook and a later re-read reporting the same turn count it once.
 */
const agentSessionIngestTurnSchema = z
	.strictObject({
		startedAt: timestampSchema,
		endedAt: timestampSchema,
		durationMs: z.number().int().min(0).max(MAX_TURN_DURATION_MS),
	})
	.refine((t) => Date.parse(t.startedAt) <= Date.parse(t.endedAt), {
		message: "A turn cannot end before it starts",
		path: ["endedAt"],
	});

/** An account fact as re-read from the agent's local session record. */
const accountFactSchema = z.string().min(1).max(200);

export const agentSessionIngestInputSchema = z
	.strictObject({
		// The AI coding tool the session ran in.
		product: agentSessionProductSchema,
		// The agent's own session id (Claude Code's `session.id`, Codex's
		// `conversation.id`).
		productSessionId: z.string().min(1).max(200),
		// For a subagent, at any depth: the product's id of its top-level session
		// (the `session_id` of Codex's hooks and session files). Codex only:
		// Claude Code reports its subagents within the session.
		topLevelProductSessionId: z.string().min(1).max(200).optional(),
		startedAt: timestampSchema.optional(),
		endedAt: timestampSchema.optional(),
		// Kept only when it is one line of at most 200 characters and the user
		// records titles; otherwise dropped, never cut.
		title: z.string().max(MAX_TITLE_INPUT_LENGTH).optional(),
		// The bot name the client claims. Never decides the session's user.
		botName: z.string().trim().min(1).max(100).optional(),
		// The explicit destination (a repository link file or a launch-time
		// setting). A project must come with its workspace.
		workspaceId: z.string().min(1).max(100).optional(),
		projectId: z.string().min(1).max(100).optional(),
		// The current head branch, added to the session's branches.
		branch: agentSessionBranchesSchema.element.optional(),
		// External references (opaque strings such as "github:owner/repo#123"),
		// added to the session's references.
		refs: agentSessionRefsSchema.optional(),
		// The repository remote URL, normalized to host and path on the server.
		repositoryUrl: z.string().min(1).max(2048).optional(),
		// The AI provider account re-read from the agent's local session record
		// (Claude Code's transcript `accountUuid`; Codex's session-file
		// `creator_account_id` and `rate_limits.plan_type`). It tells which of
		// the user's agents ran the session — never who the user is.
		account: z
			.strictObject({
				id: accountFactSchema.optional(),
				plan: accountFactSchema.optional(),
			})
			.optional(),
		events: z
			.array(agentSessionIngestEventSchema)
			.max(MAX_RECORDS_PER_EXPORT)
			.optional(),
		// Completed turns, whose durations add up to the session's agent time.
		// Codex only: Claude Code's agent time comes from its OTel metric.
		turns: z
			.array(agentSessionIngestTurnSchema)
			.max(MAX_RECORDS_PER_EXPORT)
			.optional(),
	})
	.refine((input) => !input.projectId || input.workspaceId, {
		message: "projectId requires workspaceId",
		path: ["projectId"],
	})
	.refine((input) => !input.turns || input.product === "codex", {
		message: "turns are accepted for Codex only",
		path: ["turns"],
	})
	.refine(
		(input) =>
			input.product !== "codex" ||
			!input.events?.some((event) => event.subagentId !== undefined),
		{
			message: "subagentId is accepted for Claude Code only",
			path: ["events"],
		},
	)
	.refine(
		(input) => !input.topLevelProductSessionId || input.product === "codex",
		{
			message: "topLevelProductSessionId is accepted for Codex only",
			path: ["topLevelProductSessionId"],
		},
	)
	.refine(
		(input) => input.topLevelProductSessionId !== input.productSessionId,
		{
			message: "A session cannot be its own subagent",
			path: ["topLevelProductSessionId"],
		},
	);
export type AgentSessionIngestInput = z.infer<
	typeof agentSessionIngestInputSchema
>;

/**
 * The re-read account as the facts OTel reports, so both paths key the same
 * agent: the id is Claude Code's `accountUuid` and Codex's account id.
 */
function reReadAccountFacts(
	input: AgentSessionIngestInput,
): AgentProviderAccountFacts | null {
	const { id, plan } = input.account ?? {};
	const facts: AgentProviderAccountFacts = {};
	if (id)
		facts[input.product === "claude_code" ? "accountUuid" : "accountId"] = id;
	if (plan) facts.plan = plan;
	return Object.keys(facts).length > 0 ? facts : null;
}

const millisToNanos = (ms: number) => (BigInt(ms) * 1_000_000n).toString();

/**
 * A title as stored: trimmed, one line, at most 200 characters. Anything else —
 * a multi-line summary, an overlong text — is dropped rather than cut, so no
 * part of it is stored.
 */
export function agentSessionTitle(raw: string | undefined): string | null {
	const title = raw?.trim();
	if (!title || /[\r\n\u2028\u2029]/.test(title)) return null;
	return title.length <= MAX_AGENT_SESSION_TITLE_LENGTH ? title : null;
}

/** The session facts of one ingest request, besides its batch. */
export interface AgentSessionFacts {
	title: string | null;
	claimedBotName: string | null;
	branch: string | null;
	/** Distinct references, in order of first appearance. */
	refs: string[] | null;
	/** The explicit destination the client named, for destination resolution. */
	explicitDestination: { workspaceId: string; projectId: string | null } | null;
}

/**
 * Maps one ingest request to the batch the OTLP path also produces — so both
 * merge into the same session — plus the facts OTel lacks. The session's start
 * is the earliest time the request reports and its end the latest, as on the
 * OTLP path; a request that reports no time starts the session at `now`, and
 * an earlier report moves the start back.
 */
export function mapAgentSessionIngest(
	input: AgentSessionIngestInput,
	now: Date = new Date(),
): { batch: AgentSessionBatch; facts: AgentSessionFacts } {
	const events = (input.events ?? []).map((e) => ({
		requestId: e.requestId,
		timestamp: new Date(e.timestamp),
		model: e.model,
		inputTokens: e.inputTokens,
		outputTokens: e.outputTokens,
		cacheReadTokens: e.cacheReadTokens,
		cacheCreationTokens: e.cacheCreationTokens,
		reasoningOutputTokens: e.reasoningOutputTokens ?? null,
		effort: e.effort ?? null,
		serviceTier: e.serviceTier ?? null,
		speed: e.speed ?? null,
		subagentId: e.subagentId ?? null,
		durationMs: null,
		timeToFirstChunkMs: null,
		attributes: e.appVersion ? { "app.version": e.appVersion } : null,
	}));
	const turns = input.turns ?? [];
	const times = [
		input.startedAt,
		input.endedAt,
		...(input.events ?? []).map((e) => e.timestamp),
		...turns.flatMap((t) => [t.startedAt, t.endedAt]),
	]
		.filter((t) => t !== undefined)
		.map((t) => Date.parse(t));
	const latest = [
		input.endedAt,
		...(input.events ?? []).map((e) => e.timestamp),
		...turns.map((t) => t.endedAt),
	]
		.filter((t) => t !== undefined)
		.map((t) => Date.parse(t));
	return {
		batch: {
			product: input.product,
			productSessionId: input.productSessionId,
			startedAt: new Date(
				times.length > 0 ? Math.min(...times) : now.getTime(),
			),
			endedAt: latest.length > 0 ? new Date(Math.max(...latest)) : null,
			repositoryUrl: input.repositoryUrl
				? normalizeRepositoryUrl(input.repositoryUrl)
				: null,
			providerAccount: reReadAccountFacts(input),
			events,
			agentTime: turns.map((t) => ({
				startTimeUnixNano: millisToNanos(Date.parse(t.startedAt)),
				timeUnixNano: millisToNanos(Date.parse(t.endedAt)),
				durationMs: t.durationMs,
			})),
		},
		facts: {
			title: agentSessionTitle(input.title),
			claimedBotName: input.botName ?? null,
			branch: input.branch ?? null,
			refs: input.refs?.length ? [...new Set(input.refs)] : null,
			explicitDestination: input.workspaceId
				? { workspaceId: input.workspaceId, projectId: input.projectId ?? null }
				: null,
		},
	};
}
