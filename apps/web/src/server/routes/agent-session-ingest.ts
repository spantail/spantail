import { Hono } from "hono";
import { agentSessionIngestInputSchema, mapAgentSessionIngest } from "#core";
import { ingestAgentSessionBatch } from "#db";

import { validate } from "../lib/validate";
import { requireIngestAuth } from "../middleware/auth";
import { ingestBodyLimit } from "../middleware/body-limit";
import { ingestRateLimit } from "../middleware/rate-limit";
import type { AppEnv } from "../types";

/**
 * Agent-session ingest beside OpenTelemetry (docs/data-model.md, Ingest
 * paths): hooks report the facts OTel lacks, and the re-read of the agent's
 * local session record sends the model calls that did not arrive. Both merge
 * into the session the OTLP export feeds, keyed by (user, agent, session id),
 * with model calls keyed by request id, so nothing is duplicated or
 * double-counted. Authenticated by a user ingest token: the session is always
 * the token's user's, whatever the client claims.
 */
export const agentSessionIngestRoutes = new Hono<AppEnv>().post(
	"/",
	ingestBodyLimit,
	ingestRateLimit,
	async (c) => {
		const auth = requireIngestAuth(c);
		const input = validate(agentSessionIngestInputSchema, await c.req.json());
		const { batch, facts } = mapAgentSessionIngest(input);
		await ingestAgentSessionBatch(c.var.db, {
			userId: auth.userId,
			ingestTokenId: auth.tokenId,
			batch,
			explicit: facts.explicitDestination ?? undefined,
			topLevelProductSessionId: input.topLevelProductSessionId,
			facts: {
				// The user's preference decides whether a title is recorded.
				title: auth.recordAgentSessionTitles ? facts.title : null,
				claimedBotName: facts.claimedBotName,
				branch: facts.branch,
				refs: facts.refs,
			},
		});
		return c.body(null, 204);
	},
);
