import { z } from "zod";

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
