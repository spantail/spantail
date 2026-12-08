import { z } from "zod";

import { agentSessionSchema } from "./agent-session";
import { aiAgentSummarySchema } from "./ai-agent";
import { localDateSchema } from "./common";

/**
 * The Agent activity page (docs/data-model.md, Domain: Agent activity): the
 * caller's own agent sessions across their workspaces and Other, read through
 * `GET /api/v2/agent-activity`. `from`/`to` are inclusive local dates in the
 * caller's timezone, matched against a session's start.
 */
export const agentActivityQuerySchema = z
	.object({ from: localDateSchema, to: localDateSchema })
	.refine((q) => q.from <= q.to, {
		message: "from must not be after to",
		path: ["from"],
	});
export type AgentActivityQuery = z.infer<typeof agentActivityQuerySchema>;

/**
 * The input and output tokens of the caller's sessions that share a
 * destination, agent, bot, and local day (the day the session started on, in
 * the caller's timezone). A token count is null when no session in the group
 * reported its tokens; `unknownTokens` says some session in it did not, so its
 * tokens are left out rather than added as 0.
 */
export const agentActivityRowSchema = z.object({
	// Null: Other, the activity that belongs to no workspace.
	workspaceId: z.string().nullable(),
	// Null: no project (always so in Other).
	projectId: z.string().nullable(),
	agentId: z.string(),
	// The bot that ran the sessions, by the name it claimed; null: no bot.
	botName: z.string().nullable(),
	date: localDateSchema,
	inputTokens: z.number().int().min(0).nullable(),
	outputTokens: z.number().int().min(0).nullable(),
	unknownTokens: z.boolean(),
});
export type AgentActivityRow = z.infer<typeof agentActivityRowSchema>;

/** The rows, with the agents they name. */
export const agentActivitySchema = z.object({
	agents: z.array(aiAgentSummarySchema),
	rows: z.array(agentActivityRowSchema),
});
export type AgentActivity = z.infer<typeof agentActivitySchema>;

/**
 * The caller's own sessions behind a card of the Agent activity page, most
 * recently active first: in one workspace they are a member of
 * (`workspaceId`), in Other (`other=true`), or anywhere (neither), narrowed by
 * agent and bot.
 */
export const agentActivitySessionsQuerySchema = z
	.object({
		from: localDateSchema,
		to: localDateSchema,
		workspaceId: z.string().min(1).optional(),
		other: z
			.enum(["true", "false"])
			.transform((v) => v === "true")
			.optional(),
		agentId: z.string().min(1).optional(),
		botName: z.string().min(1).optional(),
		// Within a workspace: one of its projects, or its sessions without one.
		projectId: z.string().min(1).optional(),
		noProject: z
			.enum(["true", "false"])
			.transform((v) => v === "true")
			.optional(),
		limit: z.coerce.number().int().min(1).max(200).default(50),
		offset: z.coerce.number().int().min(0).default(0),
	})
	.refine((q) => q.from <= q.to, {
		message: "from must not be after to",
		path: ["from"],
	})
	.refine((q) => !(q.workspaceId && q.other), {
		message: "Pass workspaceId or other=true, not both",
		path: ["workspaceId"],
	})
	.refine((q) => !((q.projectId || q.noProject) && !q.workspaceId), {
		message: "projectId and noProject=true need workspaceId",
		path: ["projectId"],
	})
	.refine((q) => !(q.projectId && q.noProject), {
		message: "Pass projectId or noProject=true, not both",
		path: ["projectId"],
	});
/**
 * A session of the caller's on the Agent activity page, with whether a work
 * entry of theirs is linked to it.
 */
export const agentActivitySessionSchema = agentSessionSchema.extend({
	hasWorkEntry: z.boolean(),
});
export type AgentActivitySession = z.infer<typeof agentActivitySessionSchema>;

export type AgentActivitySessionsQueryData = Omit<
	z.input<typeof agentActivitySessionsQuerySchema>,
	"other" | "noProject" | "limit" | "offset"
> & { other?: boolean; noProject?: boolean; limit?: number; offset?: number };

/**
 * Assigns one of the caller's own sessions in Other to a workspace they are a
 * live member of (and optionally one of its projects). Ingest never moves an
 * assigned session.
 */
export const assignAgentSessionInputSchema = z.strictObject({
	workspaceId: z.string().min(1),
	projectId: z.string().min(1).nullable().optional(),
});
export type AssignAgentSessionInput = z.infer<
	typeof assignAgentSessionInputSchema
>;

/**
 * Links the repository of one of the caller's own sessions in Other to a
 * project: creates the repository mapping (the caller must be allowed to edit
 * the project's workspace mappings, and the repository must have none yet),
 * then moves the caller's own unresolved sessions of that repository out of
 * Other. `moved` is how many moved.
 */
export const linkAgentSessionRepositoryInputSchema = z.strictObject({
	projectId: z.string().min(1),
});
export type LinkAgentSessionRepositoryInput = z.infer<
	typeof linkAgentSessionRepositoryInputSchema
>;
export interface LinkAgentSessionRepositoryResult {
	moved: number;
}
