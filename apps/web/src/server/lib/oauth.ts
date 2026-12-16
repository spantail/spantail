import {
	type OauthProvider,
	type UsableSignIn,
	usableSignIn,
} from "@spantail/core";
import {
	type Database,
	getInstanceSettings,
	type InstanceSettingsRow,
} from "@spantail/db";

import type { SocialConfig } from "../auth";

export interface OauthCredentials {
	clientId: string;
	clientSecret: string;
}

/**
 * Reads a provider's OAuth client credentials from the environment. Secrets are
 * deploy-time config (`wrangler secret` / `.dev.vars`), never stored in the
 * database. Returns null unless both the client id and secret are present.
 */
export function oauthCredentials(
	env: Env,
	provider: OauthProvider,
): OauthCredentials | null {
	const [clientId, clientSecret] =
		provider === "google"
			? [env.GOOGLE_OAUTH_CLIENT_ID, env.GOOGLE_OAUTH_CLIENT_SECRET]
			: [env.GITHUB_OAUTH_CLIENT_ID, env.GITHUB_OAUTH_CLIENT_SECRET];
	if (clientId && clientSecret) return { clientId, clientSecret };
	return null;
}

/** Whether the runtime has credentials for a provider (gates enabling it). */
export function oauthProviderConfigured(
	env: Env,
	provider: OauthProvider,
): boolean {
	return oauthCredentials(env, provider) !== null;
}

/** How people sign in to this instance right now. */
export interface SignInConfig {
	social: SocialConfig;
	usable: UsableSignIn;
}

/**
 * Resolves the sign-in methods from the instance settings and environment
 * credentials: a provider is live only when an admin enabled it AND its
 * credentials are configured, and password sign-in follows `usableSignIn`.
 * The one place this is decided: the server's checks and what the pages show
 * both read it.
 */
export function signInConfig(
	env: Env,
	settings:
		| Pick<
				InstanceSettingsRow,
				| "googleOAuthEnabled"
				| "githubOAuthEnabled"
				| "passwordEnabled"
				| "googleAllowedDomains"
		  >
		| undefined,
): SignInConfig {
	const social: SocialConfig = {};
	if (settings?.googleOAuthEnabled) {
		const creds = oauthCredentials(env, "google");
		if (creds) {
			social.google = {
				...creds,
				allowedDomains: settings.googleAllowedDomains ?? [],
			};
		}
	}
	if (settings?.githubOAuthEnabled) {
		const creds = oauthCredentials(env, "github");
		if (creds) social.github = creds;
	}
	return {
		social,
		usable: usableSignIn(settings?.passwordEnabled ?? true, {
			google: social.google !== undefined,
			github: social.github !== undefined,
		}),
	};
}

export async function resolveSignIn(
	env: Env,
	db: Database,
): Promise<SignInConfig> {
	return signInConfig(env, await getInstanceSettings(db));
}
