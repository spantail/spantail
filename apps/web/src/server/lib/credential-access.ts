import type {
	AccessOptions,
	CredentialAccess,
	CredentialAccessInput,
	CredentialAccessMode,
	TokenScope,
} from "@spantail/core";
import {
	type Database,
	listAllWorkspaces,
	listProjectsWithMembership,
	listWorkspacesForUser,
	type NamedSelectionEntry,
} from "@spantail/db";

import { AppError } from "./errors";

/**
 * What a credential with `scopes` could reach for `user`
 * (docs/permissions.md, Credentials): the workspaces they belong to — every
 * workspace for an instance admin approving `admin` — each with the projects
 * they can read there (all of it as its admin, their own as a member). The
 * approval form and Configure choose a selection from it.
 */
export async function listAccessOptions(
	db: Database,
	user: { id: string; isAdmin: boolean },
	scopes: readonly TokenScope[],
): Promise<AccessOptions> {
	const allWorkspaces = user.isAdmin && scopes.includes("admin");
	const [workspaces, projects] = await Promise.all([
		allWorkspaces
			? listAllWorkspaces(db, user.id)
			: listWorkspacesForUser(db, user.id),
		listProjectsWithMembership(db, user.id, { allWorkspaces }),
	]);
	return workspaces.map((workspace) => {
		// The workspace-admin check is inlined: permissions.ts imports the auth
		// middleware, which imports this module through the OAuth server.
		const readsAll =
			allWorkspaces || workspace.role === "owner" || workspace.role === "admin";
		return {
			id: workspace.id,
			name: workspace.name,
			projects: projects
				.filter((p) => p.workspaceId === workspace.id && (readsAll || p.member))
				.map(({ id, name }) => ({ id, name })),
		};
	});
}

/**
 * listAccessOptions for several credentials of one user: the options differ
 * only with `admin`, so each set is read once.
 */
export function accessOptionsFor(
	db: Database,
	user: { id: string; isAdmin: boolean },
): (scopes: readonly TokenScope[]) => Promise<AccessOptions> {
	const cache = new Map<boolean, Promise<AccessOptions>>();
	return (scopes) => {
		const admin = scopes.includes("admin");
		let options = cache.get(admin);
		if (!options) {
			options = listAccessOptions(db, user, scopes);
			cache.set(admin, options);
		}
		return options;
	};
}

/**
 * Requires a selection to stay within what the person can reach: each
 * workspace among the options, each project among its projects. A selection
 * only narrows, so anything else is refused rather than stored.
 */
export function requireAccessWithinReach(
	options: AccessOptions,
	access: CredentialAccessInput,
): void {
	if (access.mode === "all") return;
	const byId = new Map(options.map((w) => [w.id, w]));
	for (const { workspaceId, projectIds } of access.workspaces) {
		const workspace = byId.get(workspaceId);
		const projects = new Set(workspace?.projects.map((p) => p.id));
		if (!workspace || projectIds?.some((id) => !projects.has(id))) {
			throw new AppError(
				"bad_request",
				"The access includes a workspace or project you cannot reach",
			);
		}
	}
}

/**
 * A credential's access as Settings lists it: `all`, or its selection with
 * names, marked when none of it is within what the person can still reach.
 */
export function describeAccess(
	mode: CredentialAccessMode,
	entries: NamedSelectionEntry[],
	options: AccessOptions,
): CredentialAccess {
	if (mode === "all") return { mode: "all" };
	const workspaces: Extract<
		CredentialAccess,
		{ mode: "selected" }
	>["workspaces"] = [];
	for (const entry of entries) {
		let workspace = workspaces.find((w) => w.workspaceId === entry.workspaceId);
		if (!workspace) {
			workspace = {
				workspaceId: entry.workspaceId,
				name: entry.workspaceName,
				projects: entry.projectId === null ? null : [],
			};
			workspaces.push(workspace);
		}
		if (entry.projectId !== null && workspace.projects) {
			workspace.projects.push({
				projectId: entry.projectId,
				name: entry.projectName ?? "",
			});
		}
	}
	const reachable = new Map(
		options.map((w) => [w.id, new Set(w.projects.map((p) => p.id))]),
	);
	const reachesNothing = !entries.some((entry) => {
		const projects = reachable.get(entry.workspaceId);
		return (
			projects !== undefined &&
			(entry.projectId === null || projects.has(entry.projectId))
		);
	});
	return { mode: "selected", workspaces, reachesNothing };
}
