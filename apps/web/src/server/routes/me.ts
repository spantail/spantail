import { updateAccountPreferencesInputSchema } from "@spantail/core";
import {
	deleteGithubIdentityByUserId,
	getGithubIdentityByUserId,
	updateUser,
} from "@spantail/db";
import { Hono } from "hono";

import {
	ALLOWED_AVATAR_TYPES,
	avatarObjectKey,
	MAX_AVATAR_BYTES,
	newAvatarToken,
	readBodyWithLimit,
	resolveAvatarUrl,
} from "../lib/avatar";
import { listAccessOptions } from "../lib/credential-access";
import { AppError } from "../lib/errors";
import { listVisibleWorkspaces } from "../lib/permissions";
import { validate } from "../lib/validate";
import { requireScope, requireSession } from "../middleware/auth";
import type { AppEnv } from "../types";

export const meRoutes = new Hono<AppEnv>()
	.get("/", async (c) => {
		const auth = requireScope(c, "read");
		const memberships = await listVisibleWorkspaces(c.var.db, auth);
		const { user } = auth;
		return c.json({ user, memberships });
	})
	// What a credential being approved or configured can be limited to: the
	// workspaces and projects the caller can reach, every workspace for an
	// instance admin when the credential holds `admin` (`?admin=true`).
	// Credentials are managed in the browser only.
	.get("/access-options", async (c) => {
		const { user } = requireSession(c);
		const admin = c.req.query("admin") === "true";
		return c.json(
			await listAccessOptions(
				c.var.db,
				user,
				admin ? ["read", "write", "admin"] : ["read", "write"],
			),
		);
	})
	// Update the caller's own account preferences (timezone, agent session
	// titles); omitted fields are unchanged. Interactive sessions only —
	// preferences are a profile concern, not an API-token operation.
	// `timezone: null` clears it back to the UTC fallback.
	.patch("/", async (c) => {
		const auth = requireSession(c);
		const { user } = auth;
		const input = validate(
			updateAccountPreferencesInputSchema,
			await c.req.json(),
		);
		await updateUser(c.var.db, user.id, input);
		const updated = { ...user, ...input };
		const memberships = await listVisibleWorkspaces(c.var.db, auth);
		return c.json({ user: updated, memberships });
	})
	// Upload (replace) the caller's avatar. Interactive sessions only — avatars
	// are a profile concern, not an API-token operation.
	.put("/avatar", async (c) => {
		const auth = requireSession(c);
		const { user } = auth;
		const contentType = c.req.header("content-type")?.split(";")[0]?.trim();
		if (!contentType || !ALLOWED_AVATAR_TYPES.has(contentType)) {
			throw new AppError(
				"unsupported_media_type",
				"Avatar must be a PNG, JPEG, WebP, or GIF image",
			);
		}
		// Stream the body with a hard cap so an oversized upload — even a chunked
		// one with no Content-Length — never fully buffers into Worker memory.
		const body = await readBodyWithLimit(c.req.raw.body, MAX_AVATAR_BYTES);
		if (body === null) {
			throw new AppError("payload_too_large", "Avatar image is too large");
		}
		if (body.byteLength === 0) {
			throw new AppError("bad_request", "Avatar image is empty");
		}
		await c.env.UPLOADS.put(avatarObjectKey(user.id), body, {
			httpMetadata: { contentType },
		});
		const token = newAvatarToken();
		await updateUser(c.var.db, user.id, { image: token });
		const memberships = await listVisibleWorkspaces(c.var.db, auth);
		return c.json({
			user: { ...user, imageUrl: resolveAvatarUrl(user.id, token) },
			memberships,
		});
	})
	// Remove the caller's avatar (falls back to initials everywhere).
	.delete("/avatar", async (c) => {
		const { user } = requireSession(c);
		await c.env.UPLOADS.delete(avatarObjectKey(user.id));
		await updateUser(c.var.db, user.id, { image: null });
		return c.body(null, 204);
	})
	// The caller's GitHub identity link (issue #159): display state for the
	// Connect GitHub card. The link itself is created by the OAuth callback,
	// so scope-gating (not session-only) is enough here — a token can read its
	// owner's link state and disconnect, mirroring other self-service rows.
	.get("/github", async (c) => {
		const { user } = requireScope(c, "read");
		const identity = await getGithubIdentityByUserId(c.var.db, user.id);
		return c.json(
			identity
				? {
						linked: true,
						login: identity.login,
						linkedAt: identity.createdAt.toISOString(),
					}
				: { linked: false },
		);
	})
	.delete("/github", async (c) => {
		const { user } = requireScope(c, "write");
		await deleteGithubIdentityByUserId(c.var.db, user.id);
		return c.body(null, 204);
	});
