import {
	AgentExportTooLargeError,
	type AgentSessionBatch,
	decodeOtlpLogsJson,
	decodeOtlpLogsProto,
	decodeOtlpMetricsJson,
	decodeOtlpMetricsProto,
	mapClaudeCodeLogs,
	mapClaudeCodeMetrics,
	mapCodexLogs,
	OtlpDecodeError,
	type OtlpResourceLogs,
	type OtlpResourceMetrics,
} from "@spantail/core";
import { ingestAgentSessionBatch } from "@spantail/db";
import { type Context, Hono } from "hono";

import { AppError } from "../lib/errors";
import { requireIngestAuth } from "../middleware/auth";
import {
	ingestBodyLimit,
	MAX_INGEST_BYTES,
	payloadTooLarge,
} from "../middleware/body-limit";
import { ingestRateLimit } from "../middleware/rate-limit";
import type { AppEnv } from "../types";

/**
 * OTLP/HTTP receiver for agent activity (docs/data-model.md, Ingest paths).
 * Clients point their exporter's base endpoint at `/api/otlp`, so the
 * signals land on `/v1/logs` and `/v1/metrics` (Claude Code exports both,
 * Codex logs only); traces are not accepted.
 * Authenticated by a user ingest token: every session belongs to the token's
 * user, whatever account the export reports. Not gated by the V1 AI agents
 * switch: in V2, signing in on a device is the opt-in. Each agent's own names are mapped
 * to Spantail's vocabulary in `@spantail/core`; everything else is dropped.
 */

class TooLarge extends Error {}

/** The request body, gunzipped when the exporter compressed it. */
async function readBody(c: Context<AppEnv>): Promise<Uint8Array> {
	const raw = new Uint8Array(await c.req.arrayBuffer());
	const encoding = c.req.header("content-encoding")?.trim().toLowerCase();
	if (!encoding || encoding === "identity") return raw;
	if (encoding !== "gzip") {
		throw new AppError("bad_request", "Unsupported content encoding");
	}
	// The body cap bounds the compressed bytes; bound the inflated ones too.
	const reader = new Blob([raw])
		.stream()
		.pipeThrough(new DecompressionStream("gzip"))
		.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			total += value.byteLength;
			if (total > MAX_INGEST_BYTES) {
				await reader.cancel();
				throw new TooLarge();
			}
			chunks.push(value);
		}
	} catch (error) {
		if (error instanceof TooLarge) throw error;
		throw new AppError("bad_request", "Invalid gzip body");
	}
	const body = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		body.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return body;
}

type Format = "json" | "protobuf";

function requestFormat(c: Context<AppEnv>): Format | null {
	const type = c.req
		.header("content-type")
		?.split(";")[0]
		?.trim()
		.toLowerCase();
	if (type === "application/json") return "json";
	if (type === "application/x-protobuf") return "protobuf";
	return null;
}

/** Handles one export request for a signal. */
function exportHandler<Payload>(
	decode: Record<Format, (body: Uint8Array) => Payload>,
	map: (payload: Payload) => AgentSessionBatch[],
) {
	return async (c: Context<AppEnv>) => {
		const auth = requireIngestAuth(c);
		const format = requestFormat(c);
		if (!format) {
			return c.json(
				{
					error: {
						code: "unsupported_media_type",
						message:
							"Content-Type must be application/json or application/x-protobuf",
					},
				},
				415,
			);
		}
		let batches: AgentSessionBatch[];
		try {
			batches = map(decode[format](await readBody(c)));
		} catch (error) {
			if (error instanceof TooLarge) return payloadTooLarge(c);
			if (
				error instanceof OtlpDecodeError ||
				error instanceof AgentExportTooLargeError
			) {
				throw new AppError("bad_request", error.message);
			}
			throw error;
		}
		for (const batch of batches) {
			await ingestAgentSessionBatch(c.var.db, {
				userId: auth.userId,
				ingestTokenId: auth.tokenId,
				batch,
			});
		}
		// An empty Export*ServiceResponse: full success.
		return format === "json"
			? c.json({})
			: c.body(null, 200, { "content-type": "application/x-protobuf" });
	};
}

export const otlpRoutes = new Hono<AppEnv>()
	.post(
		"/v1/logs",
		ingestBodyLimit,
		ingestRateLimit,
		exportHandler<OtlpResourceLogs[]>(
			{ json: decodeOtlpLogsJson, protobuf: decodeOtlpLogsProto },
			(payload) => [...mapClaudeCodeLogs(payload), ...mapCodexLogs(payload)],
		),
	)
	.post(
		"/v1/metrics",
		ingestBodyLimit,
		ingestRateLimit,
		exportHandler<OtlpResourceMetrics[]>(
			{ json: decodeOtlpMetricsJson, protobuf: decodeOtlpMetricsProto },
			(payload) => mapClaudeCodeMetrics(payload),
		),
	);
