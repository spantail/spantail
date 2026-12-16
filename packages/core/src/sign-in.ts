import type { OauthProvider } from "./instance";

/** Which sign-in methods work on the instance right now. */
export type UsableSignIn = Record<"password" | OauthProvider, boolean>;

/**
 * The methods people can sign in with. Google and GitHub are usable when an
 * admin turned them on and the server has their credentials. Password sign-in
 * is usable while it is on, and also whenever neither provider is: a setting
 * that would leave no way in at all never locks the instance.
 */
export function usableSignIn(
	passwordEnabled: boolean,
	providers: Record<OauthProvider, boolean>,
): UsableSignIn {
	return {
		google: providers.google,
		github: providers.github,
		password: passwordEnabled || !(providers.google || providers.github),
	};
}

/** Better Auth's provider id for an email + password account. */
export const PASSWORD_PROVIDER_ID = "credential";

/** Whether one of a user's sign-in accounts works now, by its provider id. */
export function isUsableAccount(
	providerId: string,
	usable: UsableSignIn,
): boolean {
	if (providerId === PASSWORD_PROVIDER_ID) return usable.password;
	if (providerId === "google") return usable.google;
	if (providerId === "github") return usable.github;
	return false;
}

/**
 * Why an admin can't run the instance without passwords on `providers` (the
 * ones that would be usable), or null when they can: some provider must be
 * usable, and the admin must have added one of those to their own account.
 * Checked both when turning password sign-in off and when turning a provider
 * off while it is.
 */
export function passwordlessBlock(
	providers: Record<OauthProvider, boolean>,
	linked: readonly OauthProvider[],
): "no_provider" | "not_linked" | null {
	if (!providers.google && !providers.github) return "no_provider";
	return linked.some((provider) => providers[provider]) ? null : "not_linked";
}
