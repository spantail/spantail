import type { Context } from "hono";
import type { ApiError, ErrorCode } from "#core";

const STATUS_BY_CODE: Record<
	ErrorCode,
	400 | 401 | 403 | 404 | 409 | 410 | 413 | 415 | 429 | 500
> = {
	bad_request: 400,
	unauthorized: 401,
	forbidden: 403,
	insufficient_scope: 403,
	not_found: 404,
	conflict: 409,
	gone: 410,
	payload_too_large: 413,
	unsupported_media_type: 415,
	rate_limited: 429,
	internal: 500,
};

export class AppError extends Error {
	constructor(
		readonly code: ErrorCode,
		message: string,
		readonly details: Omit<ApiError["error"], "code" | "message"> = {},
	) {
		super(message);
		this.name = "AppError";
	}

	get status() {
		return STATUS_BY_CODE[this.code];
	}
}

// The ingest rate limiter's window (wrangler.jsonc, INGEST_RATE_LIMITER).
const RATE_LIMIT_PERIOD_SECONDS = 60;

export function errorResponse(c: Context, error: unknown): Response {
	if (error instanceof AppError) {
		// A client told how long to wait retries once, not in a tight loop.
		if (error.code === "rate_limited") {
			c.header("Retry-After", String(RATE_LIMIT_PERIOD_SECONDS));
		}
		return c.json(
			{
				error: {
					code: error.code,
					message: error.message,
					...error.details,
				},
			} satisfies ApiError,
			error.status,
		);
	}
	console.error("unhandled error", error);
	return c.json(
		{ error: { code: "internal", message: "Internal server error" } },
		500,
	);
}
