import { z } from "zod";

import { localDateSchema, MAX_SUMMARY_GROUP_KEYS } from "./common";
import { MAX_DURATION_MINUTES } from "./duration";
import { githubItemFactsSchema } from "./github/item";
import { githubRepoFullNameSchema } from "./github/repo";

export const tagSchema = z
	.string()
	.min(1)
	.max(50)
	// Tags are single-line labels: no control characters or line/paragraph
	// separators. Those are what let untrusted tag text open a block-level
	// Markdown/HTML construct in a rendered report and swallow the rest of the
	// document (see #173); the report engine escapes output as defense in depth.
	.regex(
		/^[^\p{Cc}\p{Zl}\p{Zp}]+$/u,
		"tags must be a single line (no control characters or line breaks)",
	);

/** Shared by the note schemas and the GitHub note builder, which must never
 * compose a note the create/update schemas would reject. */
export const MAX_WORK_ENTRY_NOTE_LENGTH = 10000;

/** Client channel a work entry was created through. Server-determined, not user input. */
export const workEntrySources = ["web", "cli", "mcp", "api", "github"] as const;
export const workEntrySourceSchema = z.enum(workEntrySources);
export type WorkEntrySource = z.infer<typeof workEntrySourceSchema>;

/**
 * A GitHub issue or pull request a work entry carries. They share one number
 * space per repository, so (repo, number) names either; the repo is stored and
 * returned lowercased.
 */
export const workEntryGithubRefSchema = z.object({
	repo: githubRepoFullNameSchema,
	number: z.number().int().positive().max(999_999_999),
});
export type WorkEntryGithubRef = z.infer<typeof workEntryGithubRefSchema>;

/**
 * One of a work entry's issues or pull requests with the work logged on it:
 * the time and number of the readable entries in the workspace that carry it,
 * and GitHub's facts (null for a repository not mapped to the workspace, or
 * before GitHub has said).
 */
export const workEntryGithubRefTotalSchema = workEntryGithubRefSchema.extend({
	totalMinutes: z.number().int().min(0),
	entryCount: z.number().int().min(0),
	item: githubItemFactsSchema.nullable(),
});
export type WorkEntryGithubRefTotal = z.infer<
	typeof workEntryGithubRefTotalSchema
>;

/** Issues and pull requests one work entry can carry (3 bound parameters each). */
export const MAX_WORK_ENTRY_GITHUB_REFS = 20;

export const workEntrySchema = z.object({
	id: z.string(),
	workspaceId: z.string(),
	// Null when the project the entry was logged against has been deleted.
	projectId: z.string().nullable(),
	userId: z.string(),
	entryDate: localDateSchema,
	durationMinutes: z.number().int().positive().max(MAX_DURATION_MINUTES),
	startedAt: z.string().nullable(),
	endedAt: z.string().nullable(),
	description: z.string().min(1).max(2000),
	note: z.string().max(MAX_WORK_ENTRY_NOTE_LENGTH).nullable(),
	tags: z.array(tagSchema).max(20),
	source: workEntrySourceSchema,
	// The GitHub issues and pull requests the entry carries, separate from tags.
	githubRefs: z.array(workEntryGithubRefSchema),
	createdAt: z.string(),
	updatedAt: z.string(),
});
export type WorkEntry = z.infer<typeof workEntrySchema>;

/**
 * Agent entries one work entry can be created from. Each link binds 2
 * parameters against D1's 100-bound-parameter cap, and the ownership
 * pre-check selects the same ids in one statement.
 */
export const MAX_LINKED_AGENT_SESSIONS = 50;

export const createWorkEntryInputSchema = z.strictObject({
	workspaceId: z.string(),
	projectId: z.string(),
	// Defaults to today in the author's timezone when omitted.
	entryDate: localDateSchema.optional(),
	durationMinutes: z.number().int().positive().max(MAX_DURATION_MINUTES),
	startedAt: z.iso.datetime().optional(),
	endedAt: z.iso.datetime().optional(),
	description: z.string().min(1).max(2000),
	note: z.string().max(MAX_WORK_ENTRY_NOTE_LENGTH).optional(),
	tags: z.array(tagSchema).max(20).default([]),
	// Agent sessions (V2 `agent_sessions` ids) to link; must be the caller's
	// own sessions in the workspace.
	agentSessionIds: z
		.array(z.string())
		.max(MAX_LINKED_AGENT_SESSIONS)
		.optional(),
	// GitHub issues and pull requests the entry carries.
	githubRefs: z
		.array(workEntryGithubRefSchema)
		.max(MAX_WORK_ENTRY_GITHUB_REFS)
		.optional(),
	// The caller's current agent session, by the id its product gave it (e.g.
	// Claude Code's session_id — same bound as on ingest). Best-effort: the
	// server links the caller's own session with that productSessionId; no
	// match links nothing.
	productSessionId: z.string().min(1).max(200).optional(),
});
export type CreateWorkEntryInput = z.infer<typeof createWorkEntryInputSchema>;
export type CreateWorkEntryInputData = z.input<
	typeof createWorkEntryInputSchema
>;

/**
 * Sized for the tightest D1 budget the app supports (Workers Free: 50 queries
 * per invocation). A work-entry row binds 12 columns against the 100-bound-
 * parameter cap, so inserts are chunked at 8 rows per statement — 100 entries
 * = 13 statements in one db.batch, leaving room for the request's auth,
 * permission, and ownership queries. Clients importing more auto-split into
 * multiple requests.
 */
export const MAX_WORK_ENTRIES_PER_BATCH = 100;

/**
 * Distinct projects per batch request: each costs two permission lookups, so
 * this bounds the request's share of the same Free-plan query budget.
 */
export const MAX_PROJECTS_PER_BATCH = 10;

// Ids that could never be addressed as /work-entries/:id — the collection
// sub-routes are matched before /:id, and "." / ".." are URL dot-segments
// that normalize away before routing.
const RESERVED_WORK_ENTRY_IDS = new Set(["stats", "tags", "batch", ".", ".."]);

// Becomes the entry's primary key (and thus appears in /:id URLs), so the
// charset is restricted to URL-safe id characters, route segments are
// reserved, and path dot-segments are rejected.
export const externalIdSchema = z
	.string()
	.regex(/^[A-Za-z0-9._:-]{1,200}$/)
	.refine((id) => !RESERVED_WORK_ENTRY_IDS.has(id), {
		message:
			'reserved id; "stats", "tags", "batch", ".", and ".." cannot address an entry',
	});

// The single-create input minus workspaceId (lifted to the request top level)
// and the linking fields (agent sessions, GitHub refs: linking is a
// live-create concern, not an import one), with entryDate required — a migration must state dates
// explicitly — and an
// optional externalId as the idempotency key (same id ⇒ upsert, not duplicate).
// `user` is the author's email; only instance admins may name someone other
// than themselves (an admin importing a whole team at once). Non-admins have it
// rejected — see the batch route. Lowercased so matching is case-insensitive.
export const batchWorkEntryItemSchema = createWorkEntryInputSchema
	.omit({
		workspaceId: true,
		agentSessionIds: true,
		productSessionId: true,
		githubRefs: true,
	})
	.extend({
		entryDate: localDateSchema,
		externalId: externalIdSchema.optional(),
		user: z.email().toLowerCase().optional(),
	});
export type BatchWorkEntryItem = z.infer<typeof batchWorkEntryItemSchema>;
export type BatchWorkEntryItemData = z.input<typeof batchWorkEntryItemSchema>;

export const createWorkEntriesBatchInputSchema = z.strictObject({
	workspaceId: z.string(),
	entries: z
		.array(batchWorkEntryItemSchema)
		.min(1)
		.max(MAX_WORK_ENTRIES_PER_BATCH),
});
export type CreateWorkEntriesBatchInput = z.infer<
	typeof createWorkEntriesBatchInputSchema
>;
export type CreateWorkEntriesBatchInputData = z.input<
	typeof createWorkEntriesBatchInputSchema
>;

export const createWorkEntriesBatchResultSchema = z.object({
	// Entries processed (created or updated).
	count: z.number().int().min(1),
});
export type CreateWorkEntriesBatchResult = z.infer<
	typeof createWorkEntriesBatchResultSchema
>;

export const updateWorkEntryInputSchema = z
	.strictObject({
		// Nullable so an entry orphaned by a project deletion can be edited
		// without being forced to reassign a project.
		projectId: z.string().nullable(),
		entryDate: localDateSchema,
		durationMinutes: z.number().int().positive().max(MAX_DURATION_MINUTES),
		startedAt: z.iso.datetime().nullable(),
		endedAt: z.iso.datetime().nullable(),
		description: z.string().min(1).max(2000),
		note: z.string().max(MAX_WORK_ENTRY_NOTE_LENGTH).nullable(),
		tags: z.array(tagSchema).max(20),
		// Replace the entry's links when present: the full set of linked agent
		// sessions (the caller's own, in the entry's workspace) and of GitHub
		// issues and pull requests.
		agentSessionIds: z.array(z.string()).max(MAX_LINKED_AGENT_SESSIONS),
		githubRefs: z
			.array(workEntryGithubRefSchema)
			.max(MAX_WORK_ENTRY_GITHUB_REFS),
	})
	.partial();
export type UpdateWorkEntryInput = z.infer<typeof updateWorkEntryInputSchema>;

/** What a work-entry summary can group by. */
export const workEntryGroupKeys = ["date", "project", "user", "tag"] as const;
export type WorkEntryGroupKey = (typeof workEntryGroupKeys)[number];

/**
 * A work-entry summary: per group, the minutes logged and the number of
 * entries. Grouped by `tag`, an entry counts once in each of its tags' groups
 * (and in a `tag: null` group when it has none), so tag groups overlap.
 */
export const workEntrySummarySchema = z.object({
	groups: z.array(
		z.object({
			// The group's value for each `groupBy` key; projectId is null for an
			// entry with no project.
			key: z
				.object({
					date: localDateSchema,
					projectId: z.string().nullable(),
					userId: z.string(),
					tag: z.string().nullable(),
				})
				.partial(),
			minutes: z.number().int().min(0),
			entryCount: z.number().int().min(0),
		}),
	),
});
export type WorkEntrySummary = z.infer<typeof workEntrySummarySchema>;

export const listWorkEntriesQuerySchema = z.strictObject({
	workspaceId: z.string(),
	projectId: z.string().optional(),
	userId: z.string().optional(),
	tag: tagSchema.optional(),
	// Only entries linked to a session of this agent (docs/data-model.md).
	agentId: z.string().min(1).optional(),
	from: localDateSchema.optional(),
	to: localDateSchema.optional(),
	limit: z.coerce.number().int().min(1).max(200).default(50),
	offset: z.coerce.number().int().min(0).default(0),
});
export type ListWorkEntriesQuery = z.infer<typeof listWorkEntriesQuerySchema>;
// z.coerce fields have an `unknown` input type; clients send numbers.
export type ListWorkEntriesQueryData = Omit<
	z.input<typeof listWorkEntriesQuerySchema>,
	"limit" | "offset"
> & { limit?: number; offset?: number };

/**
 * A work-entry summary: the list's filters, without paging, and up to four
 * keys to group by (`groupBy=date,user`; none: one group over everything).
 */
export const workEntrySummaryQuerySchema = listWorkEntriesQuerySchema
	.omit({ limit: true, offset: true })
	.extend({
		groupBy: z
			.string()
			.optional()
			.transform((v) => (v ? v.split(",") : []))
			.pipe(
				z
					.array(z.enum(workEntryGroupKeys))
					.max(MAX_SUMMARY_GROUP_KEYS)
					.refine((keys) => new Set(keys).size === keys.length, {
						message: "groupBy lists a key twice",
					}),
			),
	});
export type WorkEntrySummaryQuery = z.infer<typeof workEntrySummaryQuerySchema>;
export type WorkEntrySummaryQueryData = Omit<
	z.input<typeof workEntrySummaryQuerySchema>,
	"groupBy"
> & { groupBy?: WorkEntryGroupKey[] };

// Distinct tags in scope, for populating the tag filter dropdown.
export const workEntryTagsQuerySchema = z.strictObject({
	workspaceId: z.string(),
	projectId: z.string().optional(),
	userId: z.string().optional(),
});
export type WorkEntryTagsQuery = z.infer<typeof workEntryTagsQuerySchema>;
