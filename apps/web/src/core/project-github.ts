import { z } from "zod";

import { agentSessionSchema, tokensByAgentSchema } from "./agent-session";
import { localDateSchema } from "./common";
import { githubItemFactsSchema } from "./github/item";
import { workEntrySchema } from "./work-entry";

/**
 * Lists a project's issues and pull requests: the ones a work entry or an
 * agent session of the period points at, narrowed like the project page (to
 * a member, or to one member's bot).
 */
export const projectGithubQuerySchema = z.strictObject({
	from: localDateSchema,
	to: localDateSchema,
	userId: z.string().min(1).optional(),
	botName: z.string().min(1).optional(),
});
export type ProjectGithubQuery = z.infer<typeof projectGithubQuerySchema>;

/**
 * Lists a workspace's issues and pull requests: the ones a work entry or an
 * agent session of the period points at, optionally only one project's and
 * one member's. Unlike a project's list, the project and the member narrow
 * the totals too: each item's numbers cover just that scope, any date.
 */
export const workspaceGithubQuerySchema = z.strictObject({
	from: localDateSchema,
	to: localDateSchema,
	projectId: z.string().min(1).optional(),
	userId: z.string().min(1).optional(),
});
export type WorkspaceGithubQuery = z.infer<typeof workspaceGithubQuerySchema>;

/**
 * One issue or pull request of a project (or of a workspace's list, whose
 * totals cover the list's scope instead). The period and the filter only
 * pick which are listed: `lastActivityDate` is the newest day of the
 * period's matching work entries and sessions on it, while `workMinutes`,
 * `tokensByAgent`, and `unknownSessions` are its whole total in the project —
 * any date, any member — over what the caller may read. Tokens come per agent,
 * never added up across agents.
 */
export const projectGithubItemSchema = z.object({
	repo: z.string(),
	number: z.number().int().positive(),
	item: githubItemFactsSchema.nullable(),
	lastActivityDate: localDateSchema,
	// Null when no readable work entry carries it.
	workMinutes: z.number().int().min(0).nullable(),
	// Known usage of the sessions on it, per agent; empty when none is known.
	tokensByAgent: tokensByAgentSchema,
	// Sessions on it whose usage is unknown: left out, never counted as 0.
	unknownSessions: z.number().int().min(0),
});
export type ProjectGithubItem = z.infer<typeof projectGithubItemSchema>;

/** One issue or pull request of a project, in full: everything on it. */
export const projectGithubItemQuerySchema = z.strictObject({
	repo: z.string().min(1),
	number: z.coerce.number().int().positive(),
});

/**
 * One issue or pull request of a workspace, in full: the work entries and
 * sessions on it, optionally only one project's and one member's.
 */
export const workspaceGithubItemQuerySchema = z.strictObject({
	repo: z.string().min(1),
	number: z.coerce.number().int().positive(),
	projectId: z.string().min(1).optional(),
	userId: z.string().min(1).optional(),
});
export type WorkspaceGithubItemQuery = z.infer<
	typeof workspaceGithubItemQuerySchema
>;

export const projectGithubItemDetailSchema = z.object({
	repo: z.string(),
	number: z.number().int().positive(),
	item: githubItemFactsSchema.nullable(),
	// The readable work entries and agent sessions on it in the scope asked
	// for (a project, or a workspace optionally narrowed), any date.
	workEntries: z.array(workEntrySchema),
	agentSessions: z.array(agentSessionSchema),
});
export type ProjectGithubItemDetail = z.infer<
	typeof projectGithubItemDetailSchema
>;

/**
 * What removing the caller's own link to an issue or pull request in a
 * workspace unlinked: how many of their work entries and agent sessions.
 */
export interface UnlinkGithubItemResult {
	workEntries: number;
	agentSessions: number;
}
