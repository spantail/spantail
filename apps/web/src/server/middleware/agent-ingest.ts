import { createMiddleware } from "hono/factory";

import { AppError } from "../lib/errors";
import type { AppEnv } from "../types";

/**
 * Lets an operator turn agent capture off for a whole deployment — meant for a
 * public demo where anyone can sign up (docs/security.md §1). With
 * AGENT_INGEST_ENABLED=false, signing in on a device, the connection check, and
 * every V2 agent ingest route answer 403 and store nothing. It is a deployment
 * setting, not an instance setting: in V2, signing in on a device is how each
 * user opts in, and there is no switch in the app.
 */
export const requireAgentIngestEnabled = createMiddleware<AppEnv>(
	async (c, next) => {
		if (c.env.AGENT_INGEST_ENABLED?.trim().toLowerCase() === "false") {
			throw new AppError(
				"forbidden",
				"Agent capture is turned off on this deployment",
			);
		}
		await next();
	},
);
