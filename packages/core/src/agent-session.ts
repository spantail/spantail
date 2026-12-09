import { z } from "zod";

import {
	type AgentProviderAccountFacts,
	type AgentSessionProduct,
	type AiAgentSummary,
	agentSessionProductSchema,
	aiAgentSummarySchema,
} from "./ai-agent";
import {
	FUTURE_SKEW_MS,
	localDateSchema,
	MIN_TIMESTAMP,
	todayInTimezone,
} from "./common";
import { normalizeRepositoryUrl } from "./github/repo";
import {
	type OtlpAttributes,
	type OtlpResourceLogs,
	type OtlpResourceMetrics,
	otlpNanosToMillis,
} from "./otlp";

/**
 * V2 agent sessions (docs/data-model.md, Domain: Agent activity): one run of
 * an agent, fed by its OTLP export. This module maps an agent's own telemetry
 * names to Spantail's vocabulary; only the facts below are kept and every
 * other attribute — prompts, responses, tool input and output, cost, host
 * identifiers — is dropped here, before anything reaches storage.
 */

/** Tokens used by one model within a session, in disjoint buckets. */
export const agentSessionModelUsageSchema = z.object({
	model: z.string(),
	inputTokens: z.number().int().min(0),
	outputTokens: z.number().int().min(0),
	cacheReadTokens: z.number().int().min(0),
	cacheCreationTokens: z.number().int().min(0),
});
export type AgentSessionModelUsage = z.infer<
	typeof agentSessionModelUsageSchema
>;

/** A session title: one line, at most 200 characters (docs/data-model.md). */
export const MAX_AGENT_SESSION_TITLE_LENGTH = 200;

/** One branch name or external reference, as stored on a session. */
const sessionReferenceSchema = z.string().min(1).max(200);

/**
 * A session's distinct branch names, in order of first appearance. Stored as
 * JSON on `agent_sessions.branches`; null there means unknown.
 */
export const agentSessionBranchesSchema = z
	.array(sessionReferenceSchema)
	.max(20);

/**
 * A session's distinct external references — opaque strings such as
 * "github:owner/repo#123" that the server never interprets. Stored as JSON on
 * `agent_sessions.refs`; null there means none reported.
 */
export const agentSessionRefsSchema = z.array(sessionReferenceSchema).max(20);

/**
 * An agent session as read through `/api/v2/agent-sessions`. A quantity the
 * agent has not reported is null — unknown, never 0: `usage` (tokens per
 * model and kind) and `agentTimeMs`. Elapsed time is not a field; it is
 * `endedAt - startedAt`, computed for display.
 */
export const agentSessionSchema = z.object({
	id: z.string(),
	// The AI coding tool the session ran in.
	product: agentSessionProductSchema,
	// The agent it ran as. Ingest always sets it; the field stays nullable
	// because the column does (see `userId`).
	agent: aiAgentSummarySchema.nullable(),
	// The bot that ran the session, by the name it claimed; null: run by its
	// user directly (or the claim never arrived — OTel cannot carry it).
	botName: z.string().nullable(),
	// The agent's own session id (Claude Code's `session.id`, Codex's
	// `conversation.id`).
	externalSessionId: z.string(),
	// Every session has a user. The field stays nullable because the column
	// does: tightening it would rebuild the table, which D1 cannot do safely.
	userId: z.string().nullable(),
	// Both null while the session is unclassified.
	workspaceId: z.string().nullable(),
	projectId: z.string().nullable(),
	title: z.string().nullable(),
	repositoryUrl: z.string().nullable(),
	branches: agentSessionBranchesSchema.nullable(),
	refs: agentSessionRefsSchema.nullable(),
	usage: z.array(agentSessionModelUsageSchema).nullable(),
	agentTimeMs: z.number().int().min(0).nullable(),
	startedAt: z.string(),
	endedAt: z.string().nullable(),
});
export type AgentSession = z.infer<typeof agentSessionSchema>;

/**
 * Filters for listing agent sessions. Exactly one scope: one workspace's
 * sessions (`workspaceId`), the caller's own unclassified ones
 * (`unclassified=true`), or the caller's own sessions sent through one of their
 * connected machines (`ingestTokenId`), wherever they went. `from`/`to` are
 * inclusive local dates in the viewer's timezone, matched against `startedAt`.
 */
export const listAgentSessionsQuerySchema = z
	.object({
		workspaceId: z.string().min(1).optional(),
		unclassified: z
			.enum(["true", "false"])
			.transform((v) => v === "true")
			.optional(),
		ingestTokenId: z.string().min(1).optional(),
		projectId: z.string().min(1).optional(),
		product: agentSessionProductSchema.optional(),
		agentId: z.string().min(1).optional(),
		// Narrows to one user's sessions within the scope (Home: the caller's own).
		userId: z.string().min(1).optional(),
		// Narrows to the sessions a bot ran, by the name it claimed; with
		// `userId`, one user's bot (a bot is its user and its name).
		botName: z.string().min(1).optional(),
		from: localDateSchema.optional(),
		to: localDateSchema.optional(),
		// The order: most recently active first (default), or most recently
		// started first — the order of the days sessions fall on.
		sort: z.enum(["activity", "started"]).optional(),
		limit: z.coerce.number().int().min(1).max(200).default(50),
		offset: z.coerce.number().int().min(0).default(0),
	})
	.superRefine((q, ctx) => {
		const scopes = [q.workspaceId, q.unclassified, q.ingestTokenId].filter(
			Boolean,
		).length;
		if (scopes !== 1) {
			ctx.addIssue({
				code: "custom",
				message:
					"Pass exactly one of workspaceId, unclassified=true, or ingestTokenId",
				path: ["workspaceId"],
			});
		}
		if (q.unclassified && q.projectId) {
			ctx.addIssue({
				code: "custom",
				message: "An unclassified session has no project",
				path: ["projectId"],
			});
		}
	});
export type ListAgentSessionsQuery = z.infer<
	typeof listAgentSessionsQuerySchema
>;
export type ListAgentSessionsQueryData = Omit<
	z.input<typeof listAgentSessionsQuerySchema>,
	"unclassified" | "limit" | "offset"
> & { unclassified?: boolean; limit?: number; offset?: number };

/**
 * Deletes the caller's own agent sessions: the listed `ids` (all-or-nothing),
 * or every session that arrived through one of their connected machines
 * (`ingestTokenId`), revoked or not.
 */
export const deleteAgentSessionsInputSchema = z.union([
	z.object({ ids: z.array(z.string().min(1)).min(1).max(100) }).strict(),
	z.object({ ingestTokenId: z.string().min(1) }).strict(),
]);
export type DeleteAgentSessionsInput = z.infer<
	typeof deleteAgentSessionsInputSchema
>;

/** The summary takes the list's filters, without paging. */
export type AgentSessionSummaryQueryData = Omit<
	ListAgentSessionsQueryData,
	"limit" | "offset"
>;

/** Token totals in the four disjoint kinds. */
export const agentSessionTokenTotalsSchema = z.object({
	inputTokens: z.number().int().min(0),
	outputTokens: z.number().int().min(0),
	cacheReadTokens: z.number().int().min(0),
	cacheCreationTokens: z.number().int().min(0),
	totalTokens: z.number().int().min(0),
});
export type AgentSessionTokenTotals = z.infer<
	typeof agentSessionTokenTotalsSchema
>;

/**
 * Totals over every session matching a filter. Unknown is never added as 0:
 * each total sums only the sessions whose quantity is known, the matching
 * `unknown*Count` says how many were left out, and a total is null when no
 * session's quantity is known.
 */
export const agentSessionSummarySchema = z.object({
	sessionCount: z.number().int().min(0),
	tokens: agentSessionTokenTotalsSchema.nullable(),
	unknownTokensCount: z.number().int().min(0),
	agentTimeMs: z.number().int().min(0).nullable(),
	unknownAgentTimeCount: z.number().int().min(0),
});
export type AgentSessionSummary = z.infer<typeof agentSessionSummarySchema>;

/** Tokens of one agent over a group of its sessions (a day or a project). */
const agentTokenBucketFields = {
	tokens: agentSessionTokenTotalsSchema,
};

/**
 * Tokens per agent over every session matching the list's filters, for charts
 * that show agents side by side: tokens are never added up across agents, and
 * session counts are not part of it. `tokens` sums the sessions whose usage is
 * known and is null when none is; `partlyUnknown` says some sessions were left
 * out. `byDate` (ascending; the day of `startedAt` in the viewer's timezone)
 * and `byProject` hold only known usage. Agents are ordered by their known
 * input + output tokens, most first.
 */
export const agentTokenStatsSchema = z.object({
	agents: z.array(
		z.object({
			agent: aiAgentSummarySchema,
			// The agent's user: an agent belongs to one user.
			userId: z.string().nullable(),
			tokens: agentSessionTokenTotalsSchema.nullable(),
			partlyUnknown: z.boolean(),
			byDate: z.array(
				z.object({ date: localDateSchema, ...agentTokenBucketFields }),
			),
			byProject: z.array(
				z.object({
					projectId: z.string().nullable(),
					...agentTokenBucketFields,
				}),
			),
		}),
	),
	// The bots that ran any of the sessions, each its user and claimed name.
	bots: z.array(z.object({ userId: z.string(), name: z.string() })),
	// Every day with a session, its usage known or not (ascending).
	dates: z.array(localDateSchema),
	// Each user's sessions per day (ascending by date), any agent's: how many,
	// how many of unknown usage, and the known ones' tokens. A member's figure,
	// summed across their agents; never an agent's.
	byUserDate: z.array(
		z.object({
			userId: z.string(),
			date: localDateSchema,
			sessions: z.number().int().min(0),
			unknownSessions: z.number().int().min(0),
			tokens: agentSessionTokenTotalsSchema,
		}),
	),
});
export type AgentTokenStats = z.infer<typeof agentTokenStatsSchema>;

/** One session's facts the per-agent token stats are built from. */
export interface AgentTokenStatsSession {
	agentId: string;
	userId: string | null;
	botName: string | null;
	projectId: string | null;
	startedAt: Date;
	usage: AgentSessionModelUsage[] | null;
}

const emptyTotals = (): AgentSessionTokenTotals => ({
	inputTokens: 0,
	outputTokens: 0,
	cacheReadTokens: 0,
	cacheCreationTokens: 0,
	totalTokens: 0,
});

function addTotals(
	into: AgentSessionTokenTotals,
	add: AgentSessionTokenTotals,
): void {
	into.inputTokens += add.inputTokens;
	into.outputTokens += add.outputTokens;
	into.cacheReadTokens += add.cacheReadTokens;
	into.cacheCreationTokens += add.cacheCreationTokens;
	into.totalTokens += add.totalTokens;
}

function addToBucket<K>(
	map: Map<K, AgentSessionTokenTotals>,
	key: K,
	totals: AgentSessionTokenTotals,
): void {
	const bucket = map.get(key) ?? emptyTotals();
	addTotals(bucket, totals);
	map.set(key, bucket);
}

/** The tokens an agent's headline figure shows: input + output, no cache. */
export function headlineTokens(totals: AgentSessionTokenTotals): number {
	return totals.inputTokens + totals.outputTokens;
}

/**
 * Builds {@link AgentTokenStats} from sessions, each counted on the day of its
 * start in `timezone` (docs/data-model.md: a session's calendar day is derived
 * from `startedAt` at read time). `agents` resolves an agent id to its summary;
 * a session whose agent it cannot resolve is left out.
 */
export function buildAgentTokenStats(
	sessions: AgentTokenStatsSession[],
	timezone: string,
	agents: Map<string, AiAgentSummary>,
): AgentTokenStats {
	interface Acc {
		agent: AiAgentSummary;
		userId: string | null;
		tokens: AgentSessionTokenTotals | null;
		partlyUnknown: boolean;
		byDate: Map<string, AgentSessionTokenTotals>;
		byProject: Map<string | null, AgentSessionTokenTotals>;
	}
	const byAgent = new Map<string, Acc>();
	const bots = new Map<string, { userId: string; name: string }>();
	const dates = new Set<string>();
	const byUserDate = new Map<string, AgentTokenStats["byUserDate"][number]>();
	for (const session of sessions) {
		if (session.userId) {
			const date = todayInTimezone(timezone, session.startedAt);
			const key = JSON.stringify([session.userId, date]);
			const day = byUserDate.get(key) ?? {
				userId: session.userId,
				date,
				sessions: 0,
				unknownSessions: 0,
				tokens: emptyTotals(),
			};
			byUserDate.set(key, day);
			day.sessions += 1;
			const totals = agentSessionTokenTotals(session.usage);
			if (totals) addTotals(day.tokens, totals);
			else day.unknownSessions += 1;
		}
		const agent = agents.get(session.agentId);
		if (!agent) continue;
		dates.add(todayInTimezone(timezone, session.startedAt));
		if (session.userId && session.botName) {
			bots.set(JSON.stringify([session.userId, session.botName]), {
				userId: session.userId,
				name: session.botName,
			});
		}
		let acc = byAgent.get(agent.id);
		if (!acc) {
			acc = {
				agent,
				userId: session.userId,
				tokens: null,
				partlyUnknown: false,
				byDate: new Map(),
				byProject: new Map(),
			};
			byAgent.set(agent.id, acc);
		}
		const totals = agentSessionTokenTotals(session.usage);
		if (!totals) {
			acc.partlyUnknown = true;
			continue;
		}
		acc.tokens ??= emptyTotals();
		addTotals(acc.tokens, totals);
		addToBucket(
			acc.byDate,
			todayInTimezone(timezone, session.startedAt),
			totals,
		);
		addToBucket(acc.byProject, session.projectId, totals);
	}
	const known = (acc: Acc) => (acc.tokens ? headlineTokens(acc.tokens) : -1);
	return {
		agents: [...byAgent.values()]
			.sort((a, b) => known(b) - known(a))
			.map((acc) => ({
				agent: acc.agent,
				userId: acc.userId,
				tokens: acc.tokens,
				// Partly unknown only when some usage is known; all unknown is null.
				partlyUnknown: acc.tokens !== null && acc.partlyUnknown,
				byDate: [...acc.byDate]
					.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
					.map(([date, tokens]) => ({ date, tokens })),
				byProject: [...acc.byProject]
					.sort(([, a], [, b]) => headlineTokens(b) - headlineTokens(a))
					.map(([projectId, tokens]) => ({ projectId, tokens })),
			})),
		dates: [...dates].sort(),
		byUserDate: [...byUserDate.values()].sort(
			(a, b) =>
				a.date.localeCompare(b.date) || a.userId.localeCompare(b.userId),
		),
		bots: [...bots.values()].sort(
			(a, b) =>
				a.name.localeCompare(b.name) || a.userId.localeCompare(b.userId),
		),
	};
}

/**
 * A session's tokens summed across its models, or null when its usage is
 * unknown.
 */
export function agentSessionTokenTotals(
	usage: AgentSessionModelUsage[] | null,
): AgentSessionTokenTotals | null {
	if (usage === null) return null;
	const totals = {
		inputTokens: 0,
		outputTokens: 0,
		cacheReadTokens: 0,
		cacheCreationTokens: 0,
		totalTokens: 0,
	};
	for (const u of usage) {
		totals.inputTokens += u.inputTokens;
		totals.outputTokens += u.outputTokens;
		totals.cacheReadTokens += u.cacheReadTokens;
		totals.cacheCreationTokens += u.cacheCreationTokens;
	}
	totals.totalTokens =
		totals.inputTokens +
		totals.outputTokens +
		totals.cacheReadTokens +
		totals.cacheCreationTokens;
	return totals;
}

/**
 * How a session's destination (workspace and project) was decided
 * (docs/data-model.md, Destination): reported explicitly by the client, by the
 * repository mapping, or assigned by its user. Null while unresolved. Ingest
 * never moves a session its user assigned.
 */
export const AGENT_SESSION_DESTINATION_SOURCES = [
	"explicit",
	"mapping",
	"assigned",
] as const;
export type AgentSessionDestinationSource =
	(typeof AGENT_SESSION_DESTINATION_SOURCES)[number];

/** One model call (an agent event). */
export interface AgentSessionEventInput {
	/** The model call's id; with the session, the idempotency key. */
	requestId: string;
	timestamp: Date;
	model: string;
	inputTokens: number;
	outputTokens: number;
	cacheReadTokens: number;
	cacheCreationTokens: number;
	/** Allowlisted metadata only (docs/data-model.md, OTel GenAI mapping). */
	attributes: { "app.version"?: string } | null;
}

/**
 * One agent-time data point: a delta over [start, end]. A re-sent export batch
 * repeats the point with the same bounds, which is its idempotency key.
 */
export interface AgentTimeSampleInput {
	startTimeUnixNano: string;
	timeUnixNano: string;
	durationMs: number;
}

/** What one export request says about one session. */
export interface AgentSessionBatch {
	product: AgentSessionProduct;
	externalSessionId: string;
	/** Earliest and latest event time seen in this request (epoch ms). */
	startedAt: Date;
	endedAt: Date | null;
	repositoryUrl: string | null;
	providerAccount: AgentProviderAccountFacts | null;
	events: AgentSessionEventInput[];
	agentTime: AgentTimeSampleInput[];
}

// Field bounds (docs/security.md §1). A record whose kept fields fall outside
// them is dropped; the request-wide caps below reject the whole request.
const MAX_ID_LENGTH = 200;
const MAX_MODEL_LENGTH = 200;
const MAX_FACT_LENGTH = 200;
const MAX_VERSION_LENGTH = 100;
const MAX_REPOSITORY_URL_LENGTH = 2048;
/** Tokens a single model call can plausibly use, per bucket. */
const MAX_TOKENS_PER_CALL = 100_000_000;
/** Agent time a single data point can plausibly cover (one day). */
const MAX_AGENT_TIME_POINT_MS = 24 * 60 * 60 * 1000;
/** Sessions one export request may touch. */
export const MAX_SESSIONS_PER_EXPORT = 100;
/** Model calls and agent-time points one export request may carry. */
export const MAX_RECORDS_PER_EXPORT = 5000;

/** The request exceeds a request-wide cap. */
export class AgentExportTooLargeError extends Error {}

const CLAUDE_CODE_SERVICE = "claude-code";
const CLAUDE_CODE_EVENT_PREFIX = "claude_code.";

function boundedString(
	attributes: OtlpAttributes,
	key: string,
	max: number,
): string | null {
	const value = attributes.get(key);
	return typeof value === "string" && value.length > 0 && value.length <= max
		? value
		: null;
}

function tokenCount(attributes: OtlpAttributes, key: string): number | null {
	const value = attributes.get(key) ?? 0;
	return typeof value === "number" &&
		Number.isSafeInteger(value) &&
		value >= 0 &&
		value <= MAX_TOKENS_PER_CALL
		? value
		: null;
}

function inIngestWindow(ms: number, now: Date): boolean {
	return (
		Number.isFinite(ms) &&
		ms >= Date.parse(MIN_TIMESTAMP) &&
		ms <= now.getTime() + FUTURE_SKEW_MS
	);
}

function repositoryUrl(attributes: OtlpAttributes): string | null {
	const raw = boundedString(
		attributes,
		"vcs.repository.url.full",
		MAX_REPOSITORY_URL_LENGTH,
	);
	return raw ? normalizeRepositoryUrl(raw) : null;
}

function claudeCodeProviderAccount(
	attributes: OtlpAttributes,
): AgentProviderAccountFacts | null {
	const facts: AgentProviderAccountFacts = {};
	const pick = (field: keyof AgentProviderAccountFacts, key: string) => {
		const value = boundedString(attributes, key, MAX_FACT_LENGTH);
		if (value) facts[field] = value;
	};
	pick("provider", "anthropic.provider");
	pick("accountId", "user.account_id");
	pick("accountUuid", "user.account_uuid");
	pick("organizationId", "organization.id");
	// Undocumented by Claude Code; kept when present.
	pick("plan", "anthropic.plan");
	return Object.keys(facts).length > 0 ? facts : null;
}

/** Collects per-session facts across one request. */
class SessionBatches {
	private readonly batches = new Map<string, AgentSessionBatch>();
	private recordCount = 0;

	constructor(
		private readonly product: AgentSessionProduct,
		private readonly accountFacts: (
			attributes: OtlpAttributes,
		) => AgentProviderAccountFacts | null,
	) {}

	private get(sessionId: string, at: Date): AgentSessionBatch {
		let batch = this.batches.get(sessionId);
		if (!batch) {
			if (this.batches.size >= MAX_SESSIONS_PER_EXPORT) {
				throw new AgentExportTooLargeError("Too many sessions in one export");
			}
			batch = {
				product: this.product,
				externalSessionId: sessionId,
				startedAt: at,
				endedAt: null,
				repositoryUrl: null,
				providerAccount: null,
				events: [],
				agentTime: [],
			};
			this.batches.set(sessionId, batch);
		}
		return batch;
	}

	/** Records the session-level facts every record carries. */
	touch(
		sessionId: string,
		attributes: OtlpAttributes,
		start: Date,
		end: Date | null,
	): AgentSessionBatch {
		const batch = this.get(sessionId, start);
		if (start < batch.startedAt) batch.startedAt = start;
		if (end && (!batch.endedAt || end > batch.endedAt)) batch.endedAt = end;
		batch.repositoryUrl = repositoryUrl(attributes) ?? batch.repositoryUrl;
		batch.providerAccount =
			this.accountFacts(attributes) ?? batch.providerAccount;
		return batch;
	}

	private count(): void {
		if (++this.recordCount > MAX_RECORDS_PER_EXPORT) {
			throw new AgentExportTooLargeError("Too many records in one export");
		}
	}

	addEvent(batch: AgentSessionBatch, event: AgentSessionEventInput): void {
		this.count();
		batch.events.push(event);
	}

	addAgentTime(batch: AgentSessionBatch, sample: AgentTimeSampleInput): void {
		this.count();
		batch.agentTime.push(sample);
	}

	result(): AgentSessionBatch[] {
		return [...this.batches.values()];
	}
}

const isClaudeCode = (resource: OtlpAttributes) =>
	resource.get("service.name") === CLAUDE_CODE_SERVICE;

function claudeCodeEventName(
	record: OtlpResourceLogs["records"][number],
): string | null {
	const name =
		record.eventName ??
		(record.body?.startsWith(CLAUDE_CODE_EVENT_PREFIX) ? record.body : null);
	if (name) return name;
	const short = record.attributes.get("event.name");
	return typeof short === "string" ? CLAUDE_CODE_EVENT_PREFIX + short : null;
}

/**
 * Maps Claude Code's log events. Every `claude_code.*` event of a session
 * moves its start and end; each `claude_code.api_request` becomes one agent
 * event (subagent calls share the session's `session.id`, so they roll into
 * it). Records from other services are ignored.
 */
export function mapClaudeCodeLogs(
	resourceLogs: OtlpResourceLogs[],
	now: Date = new Date(),
): AgentSessionBatch[] {
	const sessions = new SessionBatches("claude_code", claudeCodeProviderAccount);
	for (const { resource, records } of resourceLogs) {
		if (!isClaudeCode(resource)) continue;
		for (const record of records) {
			const name = claudeCodeEventName(record);
			if (!name?.startsWith(CLAUDE_CODE_EVENT_PREFIX)) continue;
			const sessionId = boundedString(
				record.attributes,
				"session.id",
				MAX_ID_LENGTH,
			);
			const ms = otlpNanosToMillis(record.timeUnixNano);
			if (!sessionId || !inIngestWindow(ms, now)) continue;
			const at = new Date(ms);

			if (name !== "claude_code.api_request") {
				sessions.touch(sessionId, record.attributes, at, at);
				continue;
			}
			const a = record.attributes;
			const requestId = boundedString(a, "request_id", MAX_ID_LENGTH);
			const model = boundedString(a, "model", MAX_MODEL_LENGTH);
			const inputTokens = tokenCount(a, "input_tokens");
			const outputTokens = tokenCount(a, "output_tokens");
			const cacheReadTokens = tokenCount(a, "cache_read_tokens");
			const cacheCreationTokens = tokenCount(a, "cache_creation_tokens");
			if (
				!requestId ||
				!model ||
				inputTokens === null ||
				outputTokens === null ||
				cacheReadTokens === null ||
				cacheCreationTokens === null
			) {
				continue;
			}
			const batch = sessions.touch(sessionId, a, at, at);
			const version = boundedString(a, "app.version", MAX_VERSION_LENGTH);
			sessions.addEvent(batch, {
				requestId,
				timestamp: at,
				model,
				inputTokens,
				outputTokens,
				cacheReadTokens,
				cacheCreationTokens,
				attributes: version ? { "app.version": version } : null,
			});
		}
	}
	return sessions.result();
}

/**
 * Maps Claude Code's metrics: agent time from `claude_code.active_time.total`
 * with `type=cli` (`type=user` is a person's keyboard time and is not
 * counted; delta temporality only, as Claude Code exports it), and the
 * session start from `claude_code.session.count`. Token
 * metrics are not used: tokens come from `claude_code.api_request`, which
 * carries an id to deduplicate on.
 */
export function mapClaudeCodeMetrics(
	resourceMetrics: OtlpResourceMetrics[],
	now: Date = new Date(),
): AgentSessionBatch[] {
	const sessions = new SessionBatches("claude_code", claudeCodeProviderAccount);
	for (const { resource, metrics } of resourceMetrics) {
		if (!isClaudeCode(resource)) continue;
		for (const metric of metrics) {
			const isSessionCount = metric.name === "claude_code.session.count";
			const isActiveTime = metric.name === "claude_code.active_time.total";
			if (!isSessionCount && !isActiveTime) continue;
			for (const point of metric.points) {
				const sessionId = boundedString(
					point.attributes,
					"session.id",
					MAX_ID_LENGTH,
				);
				const startMs = otlpNanosToMillis(point.startTimeUnixNano);
				if (!sessionId || !inIngestWindow(startMs, now)) continue;
				if (isSessionCount) {
					sessions.touch(sessionId, point.attributes, new Date(startMs), null);
					continue;
				}
				// Agent time adds up delta points only. A collector that converted the
				// sum to cumulative repeats earlier time in every point, so those are
				// dropped rather than double-counted.
				if (
					metric.temporality !== "delta" ||
					point.attributes.get("type") !== "cli"
				) {
					continue;
				}
				const durationMs = Math.round(point.value * 1000);
				if (
					!Number.isFinite(durationMs) ||
					durationMs < 0 ||
					durationMs > MAX_AGENT_TIME_POINT_MS ||
					!inIngestWindow(otlpNanosToMillis(point.timeUnixNano), now)
				) {
					continue;
				}
				sessions.addAgentTime(
					sessions.touch(sessionId, point.attributes, new Date(startMs), null),
					{
						startTimeUnixNano: point.startTimeUnixNano,
						timeUnixNano: point.timeUnixNano,
						durationMs,
					},
				);
			}
		}
	}
	return sessions.result();
}

const CODEX_EVENT_PREFIX = "codex.";

/**
 * The request-id prefix of a Codex model call taken from OpenTelemetry. Codex's
 * export has no per-call id, so such a call is keyed by its event time under
 * this prefix; it is provisional, and the re-read of Codex's session files —
 * keyed by the response id — supersedes it (docs/data-model.md, OTel GenAI
 * mapping). No other source may use the prefix.
 */
export const CODEX_OTEL_REQUEST_ID_PREFIX = "otel:";

/** A Codex token count: Codex exports them as decimal strings. */
function codexTokenCount(
	attributes: OtlpAttributes,
	key: string,
): number | null {
	const raw = attributes.get(key) ?? 0;
	const value =
		typeof raw === "string" && /^\d{1,15}$/.test(raw) ? Number(raw) : raw;
	return typeof value === "number" &&
		Number.isSafeInteger(value) &&
		value >= 0 &&
		value <= MAX_TOKENS_PER_CALL
		? value
		: null;
}

/**
 * A Codex record's time. Codex leaves the record's own timestamp unset (0) and
 * reports the time in the `event.timestamp` attribute.
 */
function codexEventTime(
	record: OtlpResourceLogs["records"][number],
): number | null {
	const stamp = boundedString(record.attributes, "event.timestamp", 64);
	const ms = stamp
		? Date.parse(stamp)
		: otlpNanosToMillis(record.timeUnixNano) || Number.NaN;
	return Number.isFinite(ms) ? ms : null;
}

function codexProviderAccount(
	attributes: OtlpAttributes,
): AgentProviderAccountFacts | null {
	const facts: AgentProviderAccountFacts = {};
	const pick = (field: keyof AgentProviderAccountFacts, key: string) => {
		const value = boundedString(attributes, key, MAX_FACT_LENGTH);
		if (value) facts[field] = value;
	};
	pick("accountId", "user.account_id");
	pick("authMode", "auth_mode");
	return Object.keys(facts).length > 0 ? facts : null;
}

/**
 * Maps Codex's log events (Codex exports logs only; its traces and metrics are
 * not accepted). Every `codex.*` event of a conversation moves its start and
 * end — `codex.conversation_starts` is the first — and each `codex.sse_event`
 * of kind `response.completed` becomes one provisional agent event. OpenAI's
 * input count includes the cached tokens (and, read the same way, the cache
 * writes), so it is converted to Spantail's disjoint buckets. Codex carries no
 * repository fact and no agent time; those come from hooks and the re-read.
 * Everything else — tool arguments and output, prompts, the user's email, MCP
 * server names — is dropped.
 */
export function mapCodexLogs(
	resourceLogs: OtlpResourceLogs[],
	now: Date = new Date(),
): AgentSessionBatch[] {
	const sessions = new SessionBatches("codex", codexProviderAccount);
	for (const { records } of resourceLogs) {
		for (const record of records) {
			const name = record.attributes.get("event.name");
			if (typeof name !== "string" || !name.startsWith(CODEX_EVENT_PREFIX)) {
				continue;
			}
			const a = record.attributes;
			const sessionId = boundedString(a, "conversation.id", MAX_ID_LENGTH);
			const ms = codexEventTime(record);
			if (!sessionId || ms === null || !inIngestWindow(ms, now)) continue;
			const at = new Date(ms);
			const touch = () => sessions.touch(sessionId, a, at, at);

			if (
				name !== "codex.sse_event" ||
				a.get("event.kind") !== "response.completed"
			) {
				touch();
				continue;
			}
			const model = boundedString(a, "model", MAX_MODEL_LENGTH);
			const input = codexTokenCount(a, "input_token_count");
			const cached = codexTokenCount(a, "cached_token_count");
			const cacheWrite = codexTokenCount(a, "cache_write_token_count");
			const output = codexTokenCount(a, "output_token_count");
			if (
				!model ||
				input === null ||
				cached === null ||
				cacheWrite === null ||
				output === null
			) {
				continue;
			}
			const version = boundedString(a, "app.version", MAX_VERSION_LENGTH);
			sessions.addEvent(touch(), {
				requestId: CODEX_OTEL_REQUEST_ID_PREFIX + at.toISOString(),
				timestamp: at,
				model,
				inputTokens: Math.max(0, input - cached - cacheWrite),
				outputTokens: output,
				cacheReadTokens: cached,
				cacheCreationTokens: cacheWrite,
				attributes: version ? { "app.version": version } : null,
			});
		}
	}
	return sessions.result();
}
