import { sql } from "drizzle-orm";
import {
	type AnySQLiteColumn,
	index,
	integer,
	primaryKey,
	sqliteTable,
	text,
	uniqueIndex,
} from "drizzle-orm/sqlite-core";
import {
	AGENT_SESSION_DESTINATION_SOURCES,
	type AgentProviderAccountFacts,
	type AgentSessionModelUsage,
	type AgentSessionProduct,
} from "#core";

import { user } from "./auth";
import { createdAtMs, projects, workEntries, workspaces } from "./domain";
import { userIngestTokens } from "./tokens";

/**
 * V2 agent: what a user has work done through, registered automatically from
 * the AI provider account a session reports — one per (user, product,
 * account). `accountKey` is `seat:<account id>`, `api_key`, or `unknown`
 * (`aiAgentAccountKey` in core); the plan is never part of it, and is kept per
 * session instead. Only the name its user gives it is stored: otherwise its
 * name is built for display. The table is not named `agents` because V1's
 * registered agents still had that name when it was added.
 */
export const aiAgents = sqliteTable(
	"ai_agents",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		product: text("product").$type<AgentSessionProduct>().notNull(),
		accountKey: text("account_key").notNull(),
		// The name its user gave it; null: none, so it is built for display.
		name: text("name"),
		createdAt: createdAtMs(),
	},
	(table) => [
		uniqueIndex("ai_agents_account_uq").on(
			table.userId,
			table.product,
			table.accountKey,
		),
	],
);

/**
 * V2 agent session: one run of an agent (Claude Code, Codex, ...), subagents
 * rolled in. Without a workspace it is unclassified: visible only to its user.
 *
 * A Codex subagent has a row of its own, which refers to its top-level session
 * (`topLevelSessionId`) and is part of it: no read returns or counts it.
 *
 * `ingestTokenId` is the user ingest token (signed-in device) the session
 * first arrived through. The reference deliberately has no ON DELETE action:
 * revoking a token is a soft revoke that keeps its row, and the reference must
 * never be cascaded or nulled, so a lost device's sessions stay findable.
 */
export const agentSessions = sqliteTable(
	"agent_sessions",
	{
		id: text("id").primaryKey(),
		// The session's user. Every session has one (ingest always sets it);
		// the column stays nullable because adding NOT NULL would rebuild the
		// table, which cascades on D1.
		userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
		ingestTokenId: text("ingest_token_id").references(
			() => userIngestTokens.id,
		),
		// The AI coding tool the session ran in (the column was `agent` until
		// the agents below were introduced).
		product: text("product").$type<AgentSessionProduct>().notNull(),
		// The agent the session ran as; ingest always sets it. No ON DELETE action: an agent is removed
		// only with its user, whose sessions go with it.
		agentId: text("agent_id").references(() => aiAgents.id),
		// The id the product gave the session (Claude Code's `session.id`,
		// Codex's `conversation.id`).
		productSessionId: text("product_session_id").notNull(),
		// The session a subagent belongs to, at any depth; null: a session of its
		// own. A subagent has no destination: its top-level session's applies.
		topLevelSessionId: text("top_level_session_id").references(
			(): AnySQLiteColumn => agentSessions.id,
			{ onDelete: "cascade" },
		),
		// Null while unclassified.
		workspaceId: text("workspace_id").references(() => workspaces.id, {
			onDelete: "cascade",
		}),
		projectId: text("project_id").references(() => projects.id, {
			onDelete: "set null",
		}),
		// How the destination was decided; null while unresolved.
		destinationSource: text("destination_source", {
			enum: AGENT_SESSION_DESTINATION_SOURCES,
		}),
		// The bot that ran the session, by the name the client claimed (hooks).
		// A bot is its user's (user, name): there is no bot table, since a bot
		// has nothing of its own to store. It never decides the session's user.
		claimedBotName: text("claimed_bot_name"),
		// Reported repository remote, normalized to host and path.
		repositoryUrl: text("repository_url"),
		// One line, at most 200 characters (written by the hook ingest). Null:
		// unknown or not recorded. Visible only where the session is.
		title: text("title"),
		// Distinct branch names, in order of first appearance. Null: unknown.
		branches: text("branches", { mode: "json" }).$type<string[] | null>(),
		// Distinct opaque external references ("github:owner/repo#123"). Null:
		// none reported.
		refs: text("refs", { mode: "json" }).$type<string[] | null>(),
		providerAccount: text("provider_account", {
			mode: "json",
		}).$type<AgentProviderAccountFacts | null>(),
		// Tokens per model: the sum over the session's events and its subagents',
		// kept in step in the transaction that changes them. Null: unknown.
		usage: text("usage", { mode: "json" }).$type<
			AgentSessionModelUsage[] | null
		>(),
		// Agent time in milliseconds: the sum over the session's own agent-time
		// samples, kept in step like the tokens. Null: unknown (never added as 0).
		agentTimeMs: integer("agent_time_ms"),
		// The time of the latest re-read call of a Codex session: provisional
		// calls up to it are superseded. Null: not re-read, or not Codex.
		rereadThrough: integer("reread_through", { mode: "timestamp_ms" }),
		startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
		endedAt: integer("ended_at", { mode: "timestamp_ms" }),
		createdAt: createdAtMs(),
		updatedAt: integer("updated_at", { mode: "timestamp_ms" })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.$onUpdate(() => new Date())
			.notNull(),
	},
	(table) => [
		// Sessions are separated per user: the same agent session id under two
		// users never mixes.
		uniqueIndex("agent_sessions_product_session_uq").on(
			table.userId,
			table.product,
			table.productSessionId,
		),
		index("agent_sessions_user_idx").on(table.userId, table.startedAt),
		index("agent_sessions_workspace_idx").on(
			table.workspaceId,
			table.startedAt,
		),
		index("agent_sessions_ingest_token_idx").on(table.ingestTokenId),
		index("agent_sessions_agent_idx").on(table.agentId, table.startedAt),
		// Subagents only, so other sessions cost no write and a read of them
		// (`top_level_session_id is null`) is never planned through it.
		index("agent_sessions_top_level_idx")
			.on(table.topLevelSessionId)
			.where(sql`${table.topLevelSessionId} is not null`),
	],
);

/**
 * V2 agent event: one model call within a session, read only as part of its
 * session. Like its session, it records the user ingest token it arrived
 * through, with no ON DELETE action (see agentSessions).
 */
export const agentSessionEvents = sqliteTable(
	"agent_session_events",
	{
		id: text("id").primaryKey(),
		agentSessionId: text("agent_session_id")
			.notNull()
			.references(() => agentSessions.id, { onDelete: "cascade" }),
		// Denormalized from the session; null while it is unclassified, and for a
		// subagent's calls.
		workspaceId: text("workspace_id").references(() => workspaces.id, {
			onDelete: "cascade",
		}),
		ingestTokenId: text("ingest_token_id").references(
			() => userIngestTokens.id,
		),
		// The model call's id (Claude Code's `request_id`, Codex's re-read
		// `response_id`, or `otel:<time>` for a provisional OTel-derived Codex
		// call); with the session — itself per (user, product, session id) — the
		// idempotency key.
		requestId: text("request_id").notNull(),
		timestamp: integer("timestamp", { mode: "timestamp_ms" }).notNull(),
		model: text("model").notNull(),
		inputTokens: integer("input_tokens").notNull(),
		outputTokens: integer("output_tokens").notNull(),
		cacheReadTokens: integer("cache_read_tokens").notNull(),
		cacheCreationTokens: integer("cache_creation_tokens").notNull(),
		// What agentSessionCallSchema says of each; null: not reported.
		reasoningOutputTokens: integer("reasoning_output_tokens"),
		effort: text("effort"),
		serviceTier: text("service_tier"),
		speed: text("speed"),
		// Claude Code's; a Codex subagent's calls are on its own session row.
		subagentId: text("subagent_id"),
		durationMs: integer("duration_ms"),
		timeToFirstChunkMs: integer("time_to_first_chunk_ms"),
		// A re-read Codex call only: the time of the provisional call it was
		// matched with, which gave it its time to first chunk; 0 when several
		// matched, so that none is picked (docs/data-model.md, Idempotency).
		otelTimestamp: integer("otel_timestamp"),
		// Allowlisted metadata only (docs/data-model.md, OTel GenAI mapping).
		attributes: text("attributes", { mode: "json" }).$type<Record<
			string,
			string
		> | null>(),
		createdAt: createdAtMs(),
	},
	(table) => [
		uniqueIndex("agent_session_events_request_uq").on(
			table.agentSessionId,
			table.requestId,
		),
		index("agent_session_events_ingest_token_idx").on(table.ingestTokenId),
		index("agent_session_events_time_idx").on(
			table.agentSessionId,
			table.timestamp,
		),
	],
);

/**
 * One agent-time data point of a session (a delta over its interval), kept so
 * a re-sent export batch — which repeats the point with the same interval —
 * is counted once. The session's agent time is their sum.
 */
export const agentSessionTimeSamples = sqliteTable(
	"agent_session_time_samples",
	{
		agentSessionId: text("agent_session_id")
			.notNull()
			.references(() => agentSessions.id, { onDelete: "cascade" }),
		// OTLP nanosecond timestamps as decimal strings (beyond 2^53).
		startTimeUnixNano: text("start_time_unix_nano").notNull(),
		timeUnixNano: text("time_unix_nano").notNull(),
		durationMs: integer("duration_ms").notNull(),
	},
	(table) => [
		primaryKey({
			columns: [
				table.agentSessionId,
				table.startTimeUnixNano,
				table.timeUnixNano,
			],
		}),
	],
);

/**
 * Work entries and agent sessions link many-to-many: which sessions a human
 * work entry was logged from. Rows cascade away with either side. A session
 * migrated from V1 kept its V1 id, so its links carried over unchanged.
 */
export const workEntryAgentEntries = sqliteTable(
	"work_entry_agent_entries",
	{
		workEntryId: text("work_entry_id")
			.notNull()
			.references(() => workEntries.id, { onDelete: "cascade" }),
		agentSessionId: text("agent_session_id")
			.notNull()
			.references(() => agentSessions.id, { onDelete: "cascade" }),
		createdAt: createdAtMs(),
	},
	(table) => [
		primaryKey({ columns: [table.workEntryId, table.agentSessionId] }),
		// The composite PK only covers workEntryId-first lookups; the session
		// side (cascade checks, per-session lookups) needs its own index.
		index("work_entry_agent_entries_agent_session_idx").on(
			table.agentSessionId,
		),
	],
);
