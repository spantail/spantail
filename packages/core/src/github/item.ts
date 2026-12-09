import { z } from "zod";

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
 * One issue or pull request with GitHub's facts, or null for a repository
 * not mapped to the workspace (or before GitHub has said).
 */
export const githubRefItemSchema = z.object({
	repo: z.string(),
	number: z.number().int().positive(),
	item: githubItemFactsSchema.nullable(),
});
export type GithubRefItem = z.infer<typeof githubRefItemSchema>;

/** (repo, number) as one key; the full name lowercased, as stored. */
export const githubItemKey = (repo: string, number: number) =>
	`${repo.toLowerCase()}#${number}`;
