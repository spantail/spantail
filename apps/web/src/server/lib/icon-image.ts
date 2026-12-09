import {
	ICON_IMAGE_MAX_BYTES,
	ICON_IMAGE_MIME_TYPES,
	isIconImageMimeType,
} from "@spantail/core";
import type { Context } from "hono";

import type { AppEnv } from "../types";
import { readBodyWithLimit } from "./avatar";
import { AppError } from "./errors";

/**
 * Icon images — a workspace logo or a project icon — live in the shared
 * UPLOADS bucket, one object per owner, overwritten on each upload. The owning
 * row stores an app-relative URL with a cache-busting "?v=" version.
 */

/** Validates and stores an uploaded icon image under `key`; returns the
 * cache-busting version to append to the served URL. */
export async function putIconImage(
	c: Context<AppEnv>,
	key: string,
): Promise<string> {
	const contentType = c.req.header("content-type")?.split(";")[0]?.trim();
	if (!contentType || !isIconImageMimeType(contentType)) {
		throw new AppError(
			"unsupported_media_type",
			`Image must be one of: ${ICON_IMAGE_MIME_TYPES.join(", ")}`,
		);
	}
	// Stream the body with a hard cap so an oversized upload — even a chunked
	// one with no Content-Length — never fully buffers into Worker memory.
	const body = await readBodyWithLimit(c.req.raw.body, ICON_IMAGE_MAX_BYTES);
	if (body === null) {
		throw new AppError(
			"payload_too_large",
			"Image exceeds the maximum size of 1 MB",
		);
	}
	if (body.byteLength === 0) {
		throw new AppError("bad_request", "Image file is empty");
	}
	await c.env.UPLOADS.put(key, body, { httpMetadata: { contentType } });
	return crypto.randomUUID().slice(0, 8);
}

/**
 * Serves a stored icon image through the Worker so the session cookie
 * authorizes it (the SPA loads it via <img>); the caller checks access first.
 * "no-cache" forces the browser to revalidate on every use, which re-runs that
 * check — so a revoked member's cached copy stops being served. The ETag makes
 * the revalidation a cheap 304 when the bytes are unchanged.
 */
export async function serveIconImage(
	c: Context<AppEnv>,
	key: string,
): Promise<Response> {
	const object = await c.env.UPLOADS.get(key);
	if (!object) throw new AppError("not_found", "Image not found");
	const headers = new Headers();
	object.writeHttpMetadata(headers);
	headers.set("etag", object.httpEtag);
	headers.set("cache-control", "private, no-cache");
	headers.set("x-content-type-options", "nosniff");
	if (c.req.header("if-none-match") === object.httpEtag) {
		return new Response(null, { status: 304, headers });
	}
	return new Response(object.body, { headers });
}

/** Deletes icon objects after their owning rows are gone. A failed delete only
 * orphans an unreachable object, and the row delete has already succeeded, so
 * a cleanup failure must not turn the response into an error. */
export async function deleteIconImagesQuietly(
	c: Context<AppEnv>,
	keys: string[],
): Promise<void> {
	if (keys.length === 0) return;
	try {
		await c.env.UPLOADS.delete(keys);
	} catch (error) {
		console.error("icon image cleanup failed", keys, error);
	}
}

export const workspaceLogoKey = (workspaceId: string) =>
	`workspaces/${workspaceId}/logo`;

export const projectIconKey = (projectId: string) =>
	`projects/${projectId}/icon`;
