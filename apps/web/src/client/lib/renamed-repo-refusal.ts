import type { TFunction } from "i18next";
import { SpantailApiError } from "#sdk";

/**
 * The message for a repository that was renamed on GitHub and is still linked
 * under its previous name; null for any other failure of linking it.
 */
export function renamedRepoRefusal(
	t: TFunction,
	err: unknown,
	repo: string | null,
): string | null {
	return err instanceof SpantailApiError && err.previousRepoFullName
		? t("settings.repositories.linkedUnderPreviousName", {
				repo,
				previous: err.previousRepoFullName,
			})
		: null;
}
