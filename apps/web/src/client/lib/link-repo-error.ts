import type { TFunction } from "i18next";
import { SpantailApiError } from "#sdk";

/**
 * The message for a failure to link a repository to a project: already linked,
 * under this name or, when it was renamed on GitHub, under its previous one.
 */
export function linkRepoErrorMessage(
	t: TFunction,
	err: Error,
	repo: string | null,
): string {
	if (!(err instanceof SpantailApiError) || err.status !== 409) {
		return err.message;
	}
	return err.previousRepoFullName
		? t("settings.repositories.linkedUnderPreviousName", {
				repo,
				previous: err.previousRepoFullName,
			})
		: t("agentActivity.sort.alreadyLinked", { repo });
}
