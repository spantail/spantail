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
