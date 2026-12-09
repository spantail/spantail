import { AppError } from "./errors";

/**
 * V1 registered agents, their agent access tokens and the V1 agent ingest
 * stopped in v2.0.0 with no compatibility window (docs/data-model.md,
 * Migration from V1). Their endpoints answer 410 Gone so an old plugin or
 * script reports why instead of a bare 401 or 404.
 */
export function retiredV1Agents(): never {
	throw new AppError(
		"gone",
		"V1 agents and agent access tokens were retired in Spantail v2. Update the Spantail plugin and connect this machine again.",
	);
}

/**
 * main's V1 API (/api/v1) stopped in v2.0.0: Spantail's API is /api/v2. An
 * old client is told to update instead of sending V1-shaped requests on.
 */
export function retiredV1Api(): never {
	throw new AppError(
		"gone",
		"The /api/v1 API was retired in Spantail v2; the API is /api/v2. Update the Spantail CLI (npm i -g @spantail/cli@latest) and the plugin.",
	);
}
