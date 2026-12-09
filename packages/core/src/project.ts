import { z } from "zod";

import { slugSchema } from "./common";

export const projectStatusSchema = z.enum(["active", "archived"]);
export type ProjectStatus = z.infer<typeof projectStatusSchema>;

/** A project's color marker, stored as an OKLCH hue (0–359). Always set: the
 * create form picks one and the column defaults when omitted. */
export const projectHueSchema = z.number().int().min(0).max(359);

/** Legacy shape markers. The field stays in the v1 API (it grows by addition),
 * but the app no longer shows it: a project is told apart by its icon — an
 * uploaded image, or else its initial on its colour. */
export const PROJECT_SYMBOLS = [
	"circle",
	"square",
	"triangle",
	"diamond",
	"star",
	"heart",
	"spade",
	"club",
	"ring",
] as const;
export const projectSymbolSchema = z.enum(PROJECT_SYMBOLS);
export type ProjectSymbol = z.infer<typeof projectSymbolSchema>;

export const projectSchema = z.object({
	id: z.string(),
	workspaceId: z.string(),
	slug: slugSchema,
	name: z.string().min(1).max(100),
	description: z.string().max(1000).nullable(),
	hue: projectHueSchema,
	symbol: projectSymbolSchema,
	// Ready-to-use URL of the uploaded icon image (with a cache-busting "?v="),
	// or null when the project shows its initial on its colour instead.
	iconUrl: z.string().nullable(),
	status: projectStatusSchema,
	createdAt: z.string(),
	archivedAt: z.string().nullable(),
});
export type Project = z.infer<typeof projectSchema>;

export const createProjectInputSchema = z.strictObject({
	slug: slugSchema,
	name: z.string().min(1).max(100),
	description: z.string().max(1000).optional(),
	hue: projectHueSchema.optional(),
	symbol: projectSymbolSchema.optional(),
	// Initial project members (workspace member ids), added with the project.
	memberUserIds: z.array(z.string()).optional(),
});
export type CreateProjectInput = z.infer<typeof createProjectInputSchema>;
export type CreateProjectInputData = z.input<typeof createProjectInputSchema>;

/** A project member, joined with the user's profile for display. */
export const projectMemberSchema = z.object({
	projectId: z.string(),
	userId: z.string(),
	name: z.string(),
	email: z.string(),
	// Ready-to-use avatar URL, or null when the member has no avatar.
	imageUrl: z.string().nullable(),
	createdAt: z.string(),
});
export type ProjectMember = z.infer<typeof projectMemberSchema>;

export const addProjectMemberInputSchema = z.strictObject({
	userId: z.string(),
});
export type AddProjectMemberInput = z.infer<typeof addProjectMemberInputSchema>;

/** A project member's avatar info, for the projects table's avatar stacks. */
export const projectMemberAvatarSchema = z.object({
	projectId: z.string(),
	userId: z.string(),
	name: z.string(),
	imageUrl: z.string().nullable(),
});
export type ProjectMemberAvatar = z.infer<typeof projectMemberAvatarSchema>;

/** `GET /workspaces/:id/project-members`: `userId=me` lists the caller's own. */
export const listWorkspaceProjectMembersQuerySchema = z.strictObject({
	userId: z.string().min(1).optional(),
});
export type ListWorkspaceProjectMembersQuery = z.infer<
	typeof listWorkspaceProjectMembersQuerySchema
>;

export const updateProjectInputSchema = z
	.strictObject({
		name: z.string().min(1).max(100),
		slug: slugSchema,
		description: z.string().max(1000).nullable(),
		hue: projectHueSchema,
		symbol: projectSymbolSchema,
		status: projectStatusSchema,
	})
	.partial();
export type UpdateProjectInput = z.infer<typeof updateProjectInputSchema>;
