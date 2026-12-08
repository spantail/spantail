import { z } from "zod";

import { agentSessionSchema } from "./agent-session";
import { workEntrySchema } from "./work-entry";

/**
 * Batch reads of how work entries and agent sessions link (docs/data-model.md:
 * they link many-to-many), for lists that annotate each row. Only links the
 * caller could already read are returned.
 */

/** The most ids one lookup takes — a list page. */
export const MAX_LINK_LOOKUP_IDS = 50;

export const linkLookupQuerySchema = z.object({
	workspaceId: z.string().min(1),
	// Comma-separated ids.
	ids: z
		.string()
		.transform((value) => [...new Set(value.split(",").filter(Boolean))])
		.pipe(z.array(z.string().min(1)).min(1).max(MAX_LINK_LOOKUP_IDS)),
});
export type LinkLookupQuery = z.infer<typeof linkLookupQuerySchema>;
export interface LinkLookupQueryData {
	workspaceId: string;
	ids: string[];
}

/** A GitHub issue or pull request by repository and number. */
export const githubIssueRefSchema = z.object({
	fullName: z.string(),
	number: z.number().int().positive(),
});
export type GithubIssueRef = z.infer<typeof githubIssueRefSchema>;

/**
 * A work entry's links: the GitHub issue or pull request it was logged
 * against (null: none), and the agent sessions it is linked to.
 */
export const workEntryLinksSchema = z.object({
	workEntryId: z.string(),
	githubRef: githubIssueRefSchema.nullable(),
	agentSessions: z.array(agentSessionSchema),
});
export type WorkEntryLinks = z.infer<typeof workEntryLinksSchema>;

/** An agent session's linked work entries. */
export const agentSessionLinksSchema = z.object({
	agentSessionId: z.string(),
	workEntries: z.array(workEntrySchema),
});
export type AgentSessionLinks = z.infer<typeof agentSessionLinksSchema>;
