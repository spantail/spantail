import type { WorkspaceRole } from "@spantail/core";
import {
	type Database,
	type EntryAccessScope,
	getMembership,
	getWorkspaceById,
	isProjectMember,
	isReportFiltersCovered,
	listAllWorkspaces,
	listOwnAgentSessionsByIds,
	listWorkspacesForUser,
	type MembershipRow,
	type WorkspaceRow,
} from "@spantail/db";
import type { Context } from "hono";

import { requireAuth, requireScope } from "../middleware/auth";
import type { AppEnv, UserAuthContext } from "../types";
import { AppError } from "./errors";

/**
 * Whether the caller acts with an instance admin's reach (Principle 1 in
 * docs/permissions.md): an instance admin in a browser session, or through a
 * credential holding `admin`. Without `admin`, an instance admin's credential
 * reaches what a plain user's would.
 */
export function actsAsInstanceAdmin(auth: UserAuthContext): boolean {
	return (
		auth.user.isAdmin &&
		(auth.via === "session" || auth.scopes.includes("admin"))
	);
}

/**
 * The caller's credential selection by workspace (`null` for a whole
 * workspace, or its selected projects), or null when the caller is not
 * limited: a browser session, or a credential with access to everything.
 */
export function credentialSelection(
	auth: UserAuthContext,
): Map<string, Set<string> | null> | null {
	if (auth.via === "session" || auth.access.mode === "all") return null;
	return auth.access.workspaces;
}

/** The caller's selection, for queries to narrow by in SQL. */
export function credentialSelectionRef(auth: UserAuthContext) {
	return auth.via !== "session" && auth.access.mode === "selected"
		? auth.access.ref
		: undefined;
}

/**
 * Whether the caller's credential reaches project-owned data in a workspace:
 * of `projectId`, or without a project (`null`, reached only through a whole
 * workspace). True when the caller is not limited. Never widens the caller's
 * own access, which is checked separately.
 */
export function credentialReaches(
	auth: UserAuthContext,
	workspaceId: string,
	projectId: string | null,
): boolean {
	const selection = credentialSelection(auth);
	if (!selection) return true;
	const projects = selection.get(workspaceId);
	if (projects === undefined) return false;
	if (projects === null) return true;
	return projectId !== null && projects.has(projectId);
}

/**
 * Whether the caller's credential covers everything a report's filters cover
 * (docs/permissions.md, Credentials): always when the caller is not limited;
 * otherwise never an instance-scope report, and a workspace's report only
 * with the workspace selected whole, or each of its projects selected.
 */
export async function credentialCoversReport(
	c: Context<AppEnv>,
	filters: { workspaceIds: string[]; projectIds?: string[] },
): Promise<boolean> {
	const ref = credentialSelectionRef(requireAuth(c));
	return !ref || isReportFiltersCovered(c.var.db, filters, ref);
}

/**
 * Requires a credential with access to everything, for what lies outside any
 * workspace selection: agent activity in Other, creating a workspace, and
 * reports over all of the person's workspaces.
 */
export function requireUnlimitedAccess(c: Context<AppEnv>): UserAuthContext {
	const auth = requireAuth(c);
	if (credentialSelection(auth)) {
		throw new AppError(
			"forbidden",
			"This credential is limited to selected workspaces and projects",
		);
	}
	return auth;
}

/** Workspace admins/owners read every project; members are scoped by ACL. */
export function isWorkspaceAdmin(role: WorkspaceRole): boolean {
	return role === "owner" || role === "admin";
}

const ROLE_RANK: Record<WorkspaceRole, number> = {
	member: 0,
	admin: 1,
	owner: 2,
};

/**
 * Asserts the caller is an instance admin (the system-wide super admin).
 * Token callers must also hold the "admin" scope. Used by the system-wide user
 * management, invitation, and instance-settings endpoints.
 */
export function requireInstanceAdmin(c: Context<AppEnv>): UserAuthContext {
	const auth = requireScope(c, "admin");
	if (!auth.user.isAdmin) {
		throw new AppError("forbidden", "Requires instance admin");
	}
	return auth;
}

/**
 * Asserts the caller may manage instance-wide report templates: either a full
 * instance admin or a user granted the template-author capability. Token
 * callers must also hold the "write" scope. Templates are instance-scoped formats, so
 * authoring is not tied to any workspace role.
 */
export function requireTemplateManager(c: Context<AppEnv>): UserAuthContext {
	const auth = requireScope(c, "write");
	if (!auth.user.isAdmin && !auth.user.canManageTemplates) {
		throw new AppError("forbidden", "Requires template management permission");
	}
	return auth;
}

/**
 * Asserts the current user may act on the workspace with at least `minRole`.
 * Members are checked against their stored role; non-members get 404 (existence
 * is not revealed) and members with an insufficient role get 403.
 *
 * Instance admins bypass membership (Principle 1 in docs/permissions.md): they
 * read and write workspace/project containers without belonging to the
 * workspace, and satisfy any `minRole` regardless of an incidental stored
 * role. The bypass returns a synthetic `admin` membership so every call site
 * behaves as if the admin were a workspace admin — an incidental `member` row
 * does not demote it, and an `owner` row is not lowered. A missing workspace is
 * still 404 for everyone, including admins.
 *
 * A credential limited to selected workspaces answers 404 for any other, as
 * for a workspace the user does not belong to; the bypass above requires the
 * `admin` scope from a credential (actsAsInstanceAdmin).
 *
 * Pass `{ write: true }` from routes that mutate workspace-scoped data: an
 * archived workspace is read-only, so those requests are rejected with 409.
 * The exceptions — unarchiving (PATCH `archived`) and deleting the workspace —
 * stay in read mode.
 */
export async function requireWorkspaceAccess(
	c: Context<AppEnv>,
	workspaceId: string,
	minRole: WorkspaceRole = "member",
	opts: { write?: boolean } = {},
): Promise<{ workspace: WorkspaceRow; membership: MembershipRow }> {
	const auth = requireAuth(c);
	const { user } = auth;
	if (credentialSelection(auth)?.has(workspaceId) === false) {
		throw new AppError("not_found", "Workspace not found");
	}
	const workspace = await getWorkspaceById(c.var.db, workspaceId);
	if (!workspace) {
		throw new AppError("not_found", "Workspace not found");
	}
	let membership = await getMembership(c.var.db, workspaceId, user.id);
	if (actsAsInstanceAdmin(auth)) {
		membership = {
			workspaceId,
			userId: user.id,
			role: membership?.role === "owner" ? "owner" : "admin",
			createdAt: membership?.createdAt ?? workspace.createdAt,
		};
	} else if (!membership) {
		throw new AppError("not_found", "Workspace not found");
	} else if (ROLE_RANK[membership.role] < ROLE_RANK[minRole]) {
		throw new AppError("forbidden", `Requires workspace ${minRole} role`);
	}
	if (opts.write && workspace.archivedAt) {
		throw new AppError("conflict", "Workspace is archived");
	}
	return { workspace, membership };
}

/**
 * Lists the workspaces a caller may see. Plain users get the workspaces they
 * belong to; instance admins get every workspace (Principle 1), with `role`
 * `null` for the ones they are not a member of so the SPA can blank the
 * workspace-scoped sidebar. A credential sees only its selection, and an
 * instance admin's only with `admin` (actsAsInstanceAdmin). Used by the `/me`
 * and `/workspaces` collection endpoints and search.
 */
export async function listVisibleWorkspaces(
	db: Database,
	auth: UserAuthContext,
): Promise<Array<WorkspaceRow & { role: MembershipRow["role"] | null }>> {
	const workspaces = actsAsInstanceAdmin(auth)
		? await listAllWorkspaces(db, auth.user.id)
		: await listWorkspacesForUser(db, auth.user.id);
	const selection = credentialSelection(auth);
	return selection ? workspaces.filter((w) => selection.has(w.id)) : workspaces;
}

export type MemberWorkspace = Awaited<
	ReturnType<typeof listWorkspacesForUser>
>[number];

/**
 * The workspaces the caller is a member of, narrowed to a credential's
 * selection: the bound of an instance-scope report.
 */
export async function listMemberWorkspaces(
	c: Context<AppEnv>,
): Promise<MemberWorkspace[]> {
	const auth = requireAuth(c);
	const workspaces = await listWorkspacesForUser(c.var.db, auth.user.id);
	const selection = credentialSelection(auth);
	return selection ? workspaces.filter((w) => selection.has(w.id)) : workspaces;
}

/**
 * Asserts every workspace id is within the union of the current user's
 * memberships and returns those memberships. Used for report scopes at
 * create/update/run time and re-checked when reading rendered snapshots,
 * so removal from a workspace also cuts access to its frozen report data.
 * A credential's memberships are those in its selection.
 */
export async function requireScopeWorkspaces(
	c: Context<AppEnv>,
	workspaceIds: string[],
): Promise<MemberWorkspace[]> {
	const workspaces = await listMemberWorkspaces(c);
	const memberIds = new Set(workspaces.map((w) => w.id));
	for (const workspaceId of workspaceIds) {
		if (!memberIds.has(workspaceId)) {
			throw new AppError(
				"forbidden",
				"Report scope includes a workspace outside your memberships",
			);
		}
	}
	return workspaces;
}

/**
 * Resolves what project-scoped entries the caller may read in a single
 * workspace. A workspace admin/owner reads every project; a plain member is
 * limited to the projects they belong to (checked in-SQL), plus unassigned and
 * their own entries. A credential is narrowed to its selection. Pass the
 * result to the entry queries' `access` option.
 */
export function resolveEntryAccess(
	c: Context<AppEnv>,
	workspaceId: string,
	membership: MembershipRow,
): EntryAccessScope {
	const auth = requireAuth(c);
	return {
		adminWorkspaceIds: isWorkspaceAdmin(membership.role) ? [workspaceId] : [],
		userId: auth.user.id,
		selection: credentialSelectionRef(auth),
	};
}

/**
 * Resolves entry-read access across several workspaces (report scope, search):
 * the workspaces where the caller is an admin grant full read; elsewhere
 * project membership (checked in-SQL) and own entries apply. An instance admin
 * reads every workspace passed in (Principle 1), including ones they only hold
 * a `member` row in, or none at all (`role: null`). A credential is narrowed to
 * its selection.
 */
export function resolveEntryAccessForWorkspaces(
	c: Context<AppEnv>,
	workspaces: Array<{ id: string; role: WorkspaceRole | null }>,
): EntryAccessScope {
	const auth = requireAuth(c);
	const instanceAdmin = actsAsInstanceAdmin(auth);
	return {
		adminWorkspaceIds: workspaces
			.filter((w) => instanceAdmin || (w.role && isWorkspaceAdmin(w.role)))
			.map((w) => w.id),
		userId: auth.user.id,
		selection: credentialSelectionRef(auth),
	};
}

/**
 * Asserts the caller may write entries against a project: workspace admins/owners
 * always may; otherwise the caller must be a member of the project. Used when an
 * entry is assigned to a project so a non-member cannot log into (and then be
 * unable to read) a project they do not belong to. A project outside a
 * credential's selection is not found.
 */
export async function requireProjectAccess(
	c: Context<AppEnv>,
	projectId: string,
	membership: MembershipRow,
): Promise<void> {
	const auth = requireAuth(c);
	if (!credentialReaches(auth, membership.workspaceId, projectId)) {
		throw new AppError("not_found", "Project not found");
	}
	if (isWorkspaceAdmin(membership.role)) return;
	if (!(await isProjectMember(c.var.db, projectId, auth.user.id))) {
		throw new AppError("forbidden", "You are not a member of this project");
	}
}

/**
 * Which slice of a user-scoped collection an admin read addresses, and who is
 * authorized for it. See docs/permissions.md (Access matrix): an admin read of
 * another user's resources is addressed either by user (`?ownerUserId`, the
 * instance admin's full `R`) or by workspace (`?workspaceId`, a workspace
 * admin's scoped `R*`).
 */
export type AdminListScope =
	| { kind: "own"; userId: string }
	| { kind: "user"; ownerUserId: string }
	| { kind: "workspace"; workspaceId: string };

/**
 * Authorizes and classifies a collection read that supports admin scoping:
 *  - `?ownerUserId` → instance admin reads that user's resources (`R`),
 *  - `?workspaceId` → workspace admin reads that workspace's data (`R*`; an
 *    instance admin reaches it too via the membership bypass),
 *  - neither → the caller reads their own (`read` scope).
 * Each admin branch uses the scope-based guards (not `requireSession`) so the
 * reads are reachable over OAuth/MCP, while a resource's own-list keeps its
 * existing middleware at the call site.
 */
export async function resolveAdminListScope(
	c: Context<AppEnv>,
	params: { ownerUserId?: string; workspaceId?: string },
): Promise<AdminListScope> {
	if (params.ownerUserId) {
		requireInstanceAdmin(c);
		return { kind: "user", ownerUserId: params.ownerUserId };
	}
	if (params.workspaceId) {
		// A workspace-scoped read still needs the "read" scope (token callers),
		// matching every other workspace read; requireWorkspaceAccess itself only
		// checks membership/role, not the token scope.
		requireScope(c, "read");
		await requireWorkspaceAccess(c, params.workspaceId, "admin");
		return { kind: "workspace", workspaceId: params.workspaceId };
	}
	const { user } = requireScope(c, "read");
	return { kind: "own", userId: user.id };
}

/**
 * Linked agent sessions must be the caller's own, in the entry's workspace.
 * Reading a colleague's session (admins and project members can) is not
 * enough: a link asserts "my work came with this session", so linking foreign
 * sessions would misattribute their work. One uniform message — missing and
 * foreign ids are indistinguishable, so the endpoint cannot be used to probe
 * other users' session ids. A session outside a credential's selection
 * counts as unknown.
 */
export async function requireOwnAgentSessions(
	c: Context<AppEnv>,
	userId: string,
	workspaceId: string,
	ids: string[],
): Promise<void> {
	if (ids.length === 0) return;
	const auth = requireAuth(c);
	const own = (
		await listOwnAgentSessionsByIds(c.var.db, { userId, workspaceId, ids })
	).filter((row) => credentialReaches(auth, workspaceId, row.projectId));
	if (own.length !== ids.length) {
		throw new AppError(
			"bad_request",
			"agentSessionIds contains an unknown or inaccessible agent entry",
		);
	}
}
