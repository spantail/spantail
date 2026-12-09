import { z } from "zod";

export const errorCodeSchema = z.enum([
	"bad_request",
	"unauthorized",
	"forbidden",
	"insufficient_scope",
	"not_found",
	"conflict",
	"gone",
	"payload_too_large",
	"unsupported_media_type",
	"rate_limited",
	"internal",
]);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

export const apiErrorSchema = z.object({
	error: z.object({
		code: z.string(),
		message: z.string(),
	}),
});

export type ApiError = z.infer<typeof apiErrorSchema>;
