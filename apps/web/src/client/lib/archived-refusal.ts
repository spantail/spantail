import { SpantailApiError } from "@spantail/sdk";

/**
 * Whether a change was refused because its target is in an archived
 * workspace — the API's 409 for agent session deletes and unlinks.
 */
export function isArchivedWorkspaceRefusal(err: unknown): boolean {
	return (
		err instanceof SpantailApiError &&
		err.status === 409 &&
		err.code === "conflict"
	);
}
