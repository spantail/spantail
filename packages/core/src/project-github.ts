import { z } from "zod";

import {
	agentSessionSchema,
	agentSessionTokenTotalsSchema,
} from "./agent-session";
import { aiAgentSummarySchema } from "./ai-agent";
import { localDateSchema } from "./common";
import { workEntrySchema } from "./work-entry";

/**
 * GitHub's facts about an issue or pull request, from the App: whether it is
 * an issue or a pull request, its title, and its state. Unknown (null) until
 * GitHub has told the instance.
 */
export const githubItemFactsSchema = z.object({
	kind: z.enum(["issue", "pull_request"]),
	title: z.string(),
	state: z.enum(["open", "closed", "merged"]),
});
export type GithubItemFacts = z.infer<typeof githubItemFactsSchema>;

/**
 * Lists a project's issues and pull requests: the ones a work entry or an
 * agent session of the period points at, narrowed like the project page (to
 * a member, or to one member's bot).
 */
export const projectGithubQuerySchema = z.object({
	from: localDateSchema,
	to: localDateSchema,
	userId: z.string().min(1).optional(),
	botName: z.string().min(1).optional(),
});
export type ProjectGithubQuery = z.infer<typeof projectGithubQuerySchema>;

/** One agent's tokens on an issue or pull request, never across agents. */
const githubItemAgentTokensSchema = z.object({
	agent: aiAgentSummarySchema,
	userId: z.string().nullable(),
	// Known usage summed; null when none of its sessions reported usage.
	tokens: agentSessionTokenTotalsSchema.nullable(),
	partlyUnknown: z.boolean(),
});

/**
 * One issue or pull request of a project. The period and the filter only
 * pick which are listed: `lastActivityDate` is the newest day of the
 * period's matching work entries and sessions on it, while `workMinutes` and
 * `agents` are its whole total in the project — any date, any member — over
 * what the caller may read.
 */
export const projectGithubItemSchema = z.object({
	repo: z.string(),
	number: z.number().int().positive(),
	item: githubItemFactsSchema.nullable(),
	lastActivityDate: localDateSchema,
	// Null when no readable work entry carries it.
	workMinutes: z.number().int().min(0).nullable(),
	agents: z.array(githubItemAgentTokensSchema),
});
export type ProjectGithubItem = z.infer<typeof projectGithubItemSchema>;

/** One issue or pull request of a project, in full: everything on it. */
export const projectGithubItemQuerySchema = z.object({
	repo: z.string().min(1),
	number: z.coerce.number().int().positive(),
});

export const projectGithubItemDetailSchema = z.object({
	repo: z.string(),
	number: z.number().int().positive(),
	item: githubItemFactsSchema.nullable(),
	// The project's readable work entries and agent sessions on it, any date.
	workEntries: z.array(workEntrySchema),
	agentSessions: z.array(agentSessionSchema),
});
export type ProjectGithubItemDetail = z.infer<
	typeof projectGithubItemDetailSchema
>;
