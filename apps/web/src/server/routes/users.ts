import {
	createUserInputSchema,
	type ManagedUser,
	updateUserInputSchema,
} from "@spantail/core";
import {
	countAdmins,
	deleteUser,
	deleteUserSessions,
	findUserByEmail,
	getInstanceSettings,
	getSignInMethodsForUser,
	getUserById,
	listSignInMethodsByUser,
	listUsers,
	listWorkspacesByUser,
	type SignInMethods,
	type UserRow,
	updateUser,
	userOwnsAnyWorkspace,
} from "@spantail/db";
import { Hono } from "hono";

import { avatarObjectKey, resolveAvatarUrl } from "../lib/avatar";
import {
	createAccount,
	createPasswordlessAccount,
} from "../lib/create-account";
import { AppError } from "../lib/errors";
import { signInConfig } from "../lib/oauth";
import { generateTempPassword } from "../lib/password";
import { requireInstanceAdmin } from "../lib/permissions";
import { validate } from "../lib/validate";
import type { AppEnv } from "../types";

function toManagedUser(
	row: UserRow,
	signIn: SignInMethods,
	workspaces: ManagedUser["workspaces"] = [],
): ManagedUser {
	return {
		id: row.id,
		name: row.name,
		email: row.email,
		imageUrl: resolveAvatarUrl(row.id, row.image),
		isAdmin: row.isAdmin ?? false,
		canManageTemplates: row.canManageTemplates ?? false,
		disabled: row.disabled ?? false,
		createdAt: row.createdAt.toISOString(),
		providers: signIn.providers,
		hasPassword: signIn.hasPassword,
		workspaces,
	};
}

export const userRoutes = new Hono<AppEnv>()
	.get("/", async (c) => {
		requireInstanceAdmin(c);
		const [rows, signInByUser, workspacesByUser] = await Promise.all([
			listUsers(c.var.db),
			listSignInMethodsByUser(c.var.db),
			listWorkspacesByUser(c.var.db),
		]);
		return c.json(
			rows.map((row) =>
				toManagedUser(
					row,
					signInByUser.get(row.id) ?? { providers: [], hasPassword: false },
					workspacesByUser.get(row.id),
				),
			),
		);
	})
	.post("/", async (c) => {
		requireInstanceAdmin(c);
		const input = validate(createUserInputSchema, await c.req.json());

		// Direct creation is the email-off path; when delivery is on, onboarding
		// goes through invitations (mirrors the opposite gate on POST /invitations).
		const settings = await getInstanceSettings(c.var.db);
		if (settings?.emailEnabled) {
			throw new AppError(
				"forbidden",
				"Email delivery is enabled; invite the user instead",
			);
		}
		if (await findUserByEmail(c.var.db, input.email)) {
			throw new AppError("conflict", "A user with this email already exists");
		}

		// Email delivery off path: create immediately with a generated password
		// that is returned exactly once for the admin to convey out of band. With
		// password sign-in off there is no password to hand over.
		const password = signInConfig(c.env, settings).usable.password
			? generateTempPassword()
			: undefined;
		const account = { email: input.email, name: input.name };
		const userId = password
			? await createAccount(c, { ...account, password })
			: await createPasswordlessAccount(c, account);
		// Admin-created accounts are vouched: mark verified so the user can link a
		// Google or GitHub account, and grant admin when requested.
		await updateUser(c.var.db, userId, {
			emailVerified: true,
			...(input.grantAdmin ? { isAdmin: true } : {}),
			...(input.grantTemplateAuthor ? { canManageTemplates: true } : {}),
		});

		const created = await getUserById(c.var.db, userId);
		if (!created) throw new AppError("internal", "User creation failed");
		return c.json(
			{
				...toManagedUser(created, {
					providers: [],
					hasPassword: password !== undefined,
				}),
				...(password ? { generatedPassword: password } : {}),
			},
			201,
		);
	})
	.patch("/:id", async (c) => {
		const { user: actor } = requireInstanceAdmin(c);
		const id = c.req.param("id");
		const input = validate(updateUserInputSchema, await c.req.json());

		const target = await getUserById(c.var.db, id);
		if (!target) throw new AppError("not_found", "User not found");

		// Demotion guards: never strip your own admin rights, and never remove the
		// last instance admin (which would lock everyone out of system management).
		if (input.isAdmin === false && (target.isAdmin ?? false)) {
			if (target.id === actor.id) {
				throw new AppError(
					"forbidden",
					"You cannot remove your own admin role",
				);
			}
			if ((await countAdmins(c.var.db)) <= 1) {
				throw new AppError(
					"forbidden",
					"Cannot remove the last instance admin",
				);
			}
		}

		// Disable guards: never lock yourself out, and never disable the last
		// instance admin (which would also lock everyone out of system management).
		if (input.disabled === true && !(target.disabled ?? false)) {
			if (target.id === actor.id) {
				throw new AppError("forbidden", "You cannot disable your own account");
			}
			if ((target.isAdmin ?? false) && (await countAdmins(c.var.db)) <= 1) {
				throw new AppError(
					"forbidden",
					"Cannot disable the last instance admin",
				);
			}
		}

		const patch: Partial<
			Pick<UserRow, "name" | "isAdmin" | "canManageTemplates" | "disabled">
		> = {};
		if (input.name !== undefined) patch.name = input.name;
		if (input.isAdmin !== undefined) patch.isAdmin = input.isAdmin;
		if (input.canManageTemplates !== undefined)
			patch.canManageTemplates = input.canManageTemplates;
		if (input.disabled !== undefined) patch.disabled = input.disabled;
		const updated = await updateUser(c.var.db, id, patch);
		if (!updated) throw new AppError("not_found", "User not found");
		// Disabling must lock the account out immediately, including Better Auth's
		// own session endpoints the SPA route guards call, so drop its sessions.
		if (input.disabled === true) await deleteUserSessions(c.var.db, id);
		const [signIn, workspacesByUser] = await Promise.all([
			getSignInMethodsForUser(c.var.db, updated.id),
			listWorkspacesByUser(c.var.db),
		]);
		return c.json(
			toManagedUser(updated, signIn, workspacesByUser.get(updated.id)),
		);
	})
	.delete("/:id", async (c) => {
		const { user: actor } = requireInstanceAdmin(c);
		const id = c.req.param("id");

		const target = await getUserById(c.var.db, id);
		if (!target) throw new AppError("not_found", "User not found");
		if (target.id === actor.id) {
			throw new AppError("forbidden", "You cannot delete your own account");
		}
		if ((target.isAdmin ?? false) && (await countAdmins(c.var.db)) <= 1) {
			throw new AppError("forbidden", "Cannot remove the last instance admin");
		}
		// Deleting a user cascades their workspace memberships, which would orphan
		// any workspace they own. Require the workspace to be handled first.
		if (await userOwnsAnyWorkspace(c.var.db, id)) {
			throw new AppError(
				"conflict",
				"This user owns a workspace; reassign or delete the workspace first",
			);
		}

		// Remove the avatar before the irreversible DB delete so cleanup stays
		// retryable: if this fails, the user still exists and the whole operation
		// can be retried; afterwards the orphaned R2 object can no longer be
		// streamed by anyone holding a stale reference to the id. A no-op when the
		// user had no uploaded avatar.
		await c.env.UPLOADS.delete(avatarObjectKey(id));
		await deleteUser(c.var.db, id);
		return c.body(null, 204);
	});
