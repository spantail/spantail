import {
	createWorkspaceInputSchema,
	updateWorkspaceInputSchema,
} from "@spantail/core";
import {
	createWorkspace,
	deleteWorkspace,
	getWorkspaceBySlug,
	listProjects,
	updateWorkspace,
} from "@spantail/db";
import { Hono } from "hono";

import { AppError } from "../lib/errors";
import {
	deleteIconImagesQuietly,
	projectIconKey,
	putIconImage,
	serveIconImage,
	workspaceLogoKey,
} from "../lib/icon-image";
import {
	listVisibleWorkspaces,
	requireUnlimitedAccess,
	requireWorkspaceAccess,
} from "../lib/permissions";
import { validate } from "../lib/validate";
import { requireScope } from "../middleware/auth";
import type { AppEnv } from "../types";
import { githubMappingRoutes } from "./github-mappings";
import { memberRoutes } from "./members";
import {
	workspaceProjectMemberRoutes,
	workspaceProjectRoutes,
} from "./projects";

export const workspaceRoutes = new Hono<AppEnv>()
	.get("/", async (c) => {
		const auth = requireScope(c, "read");
		return c.json(await listVisibleWorkspaces(c.var.db, auth));
	})
	// A credential limited to selected workspaces could not reach the new
	// one, so creating a workspace needs one with access to everything.
	.post("/", async (c) => {
		const { user } = requireScope(c, "admin");
		requireUnlimitedAccess(c);
		if (!user.isAdmin) {
			throw new AppError(
				"forbidden",
				"Only instance admins can create workspaces",
			);
		}
		const input = validate(createWorkspaceInputSchema, await c.req.json());
		if (await getWorkspaceBySlug(c.var.db, input.slug)) {
			throw new AppError(
				"conflict",
				"A workspace with this slug already exists",
			);
		}
		const workspace = await createWorkspace(c.var.db, {
			...input,
			ownerUserId: user.id,
		});
		return c.json(workspace, 201);
	})
	.get("/:id", async (c) => {
		requireScope(c, "read");
		const { workspace } = await requireWorkspaceAccess(c, c.req.param("id"));
		return c.json(workspace);
	})
	.patch("/:id", async (c) => {
		requireScope(c, "admin");
		const workspaceId = c.req.param("id");
		// Read mode so unarchiving stays reachable; while archived, `archived` is
		// the only field this route accepts — everything else needs an unarchive
		// first, keeping the workspace read-only in one place.
		const { workspace } = await requireWorkspaceAccess(c, workspaceId, "admin");
		const input = validate(updateWorkspaceInputSchema, await c.req.json());
		const { archived, ...rest } = input;
		if (workspace.archivedAt && Object.keys(rest).length > 0) {
			throw new AppError("conflict", "Workspace is archived");
		}
		if (rest.slug !== undefined) {
			const existing = await getWorkspaceBySlug(c.var.db, rest.slug);
			if (existing && existing.id !== workspaceId) {
				throw new AppError(
					"conflict",
					"A workspace with this slug already exists",
				);
			}
		}
		const updated = await updateWorkspace(c.var.db, workspaceId, {
			...rest,
			...(archived === undefined
				? {}
				: { archivedAt: archived ? new Date() : null }),
		});
		return c.json(updated);
	})
	// Deleting a workspace is owner-only (plus instance admins via the bypass);
	// workspace admins manage settings but cannot destroy the container. FK
	// cascades remove members, projects, entries, agent telemetry, and agent
	// tokens bound to the workspace. Read mode: an archived workspace is still
	// deletable.
	.delete("/:id", async (c) => {
		requireScope(c, "admin");
		const workspaceId = c.req.param("id");
		await requireWorkspaceAccess(c, workspaceId, "owner");
		// Project ids are read first: the cascade removes the rows that name
		// their icons.
		const projects = await listProjects(c.var.db, workspaceId);
		await deleteWorkspace(c.var.db, workspaceId);
		// Image cleanup after the rows are gone, so a failed delete never strips
		// the logo from a workspace that then failed to delete.
		await deleteIconImagesQuietly(c, [
			workspaceLogoKey(workspaceId),
			...projects.filter((p) => p.iconUrl).map((p) => projectIconKey(p.id)),
		]);
		return c.body(null, 204);
	})
	.get("/:id/logo", async (c) => {
		requireScope(c, "read");
		const workspaceId = c.req.param("id");
		await requireWorkspaceAccess(c, workspaceId);
		return serveIconImage(c, workspaceLogoKey(workspaceId));
	})
	.put("/:id/logo", async (c) => {
		requireScope(c, "admin");
		const workspaceId = c.req.param("id");
		await requireWorkspaceAccess(c, workspaceId, "admin", { write: true });
		const version = await putIconImage(c, workspaceLogoKey(workspaceId));
		const updated = await updateWorkspace(c.var.db, workspaceId, {
			logoUrl: `/api/v2/workspaces/${workspaceId}/logo?v=${version}`,
		});
		return c.json(updated);
	})
	.delete("/:id/logo", async (c) => {
		requireScope(c, "admin");
		const workspaceId = c.req.param("id");
		await requireWorkspaceAccess(c, workspaceId, "admin", { write: true });
		await c.env.UPLOADS.delete(workspaceLogoKey(workspaceId));
		await updateWorkspace(c.var.db, workspaceId, { logoUrl: null });
		return c.body(null, 204);
	})
	.route("/:id/members", memberRoutes)
	.route("/:id/projects", workspaceProjectRoutes)
	.route("/:id/project-members", workspaceProjectMemberRoutes)
	.route("/:id/linked-repositories", githubMappingRoutes);
