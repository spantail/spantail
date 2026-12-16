import {
	type EmailSettings,
	type Instance,
	normalizeAllowedDomains,
	type OauthSettings,
	passwordlessBlock,
	updateEmailSettingsInputSchema,
	updateOauthSettingsInputSchema,
} from "@spantail/core";
import {
	countUsers,
	getGithubAppConfig,
	getInstanceSettings,
	getSignInMethodsForUser,
	type InstanceSettingsRow,
	upsertInstanceOauthSettings,
	upsertInstanceSettings,
} from "@spantail/db";
import { Hono } from "hono";

import { AppError } from "../lib/errors";
import { oauthProviderConfigured, signInConfig } from "../lib/oauth";
import { requireInstanceAdmin } from "../lib/permissions";
import { checkForUpdate } from "../lib/update-check";
import { validate } from "../lib/validate";
import type { AppEnv } from "../types";

function toEmailSettings(row: InstanceSettingsRow | undefined): EmailSettings {
	return {
		emailEnabled: row?.emailEnabled ?? false,
		emailFromAddress: row?.emailFromAddress ?? null,
		emailFromName: row?.emailFromName ?? null,
	};
}

function toOauthSettings(
	env: Env,
	row: InstanceSettingsRow | undefined,
): OauthSettings {
	return {
		google: {
			enabled: row?.googleOAuthEnabled ?? false,
			configured: oauthProviderConfigured(env, "google"),
		},
		github: {
			enabled: row?.githubOAuthEnabled ?? false,
			configured: oauthProviderConfigured(env, "github"),
		},
		passwordEnabled: signInConfig(env, row).usable.password,
		googleAllowedDomains: row?.googleAllowedDomains ?? [],
	};
}

export const instanceRoutes = new Hono<AppEnv>()
	// Public: the login, invitation, and forgot-password screens read it signed
	// out. Never exposes settings beyond these booleans (no from address, no
	// credentials).
	.get("/", async (c) => {
		const settings = await getInstanceSettings(c.var.db);
		const { usable } = signInConfig(c.env, settings);
		const instance: Instance = {
			version: __APP_VERSION__,
			emailEnabled: settings?.emailEnabled ?? false,
			authProviders: {
				google: usable.google,
				github: usable.github,
			},
			passwordEnabled: usable.password,
			selfSignupAvailable: (await countUsers(c.var.db)) === 0,
		};
		// Signed-in callers also learn whether a GitHub App is configured (it gates
		// the Connect GitHub card) and whether a newer release exists, surfaced on
		// the System page to any member so more people notice when the instance is
		// behind. The update check is an outbound request, so an anonymous caller
		// never triggers it: this endpoint is no open proxy to GitHub. Best-effort
		// and cached.
		const auth = c.var.auth;
		if (!auth || auth.via === "ingest") return c.json(instance);
		const [app, update] = await Promise.all([
			getGithubAppConfig(c.var.db),
			checkForUpdate(__APP_VERSION__),
		]);
		return c.json({
			...instance,
			githubAppEnabled: app !== undefined,
			latestVersion: update.latest,
			updateAvailable: update.updateAvailable,
		} satisfies Instance);
	})
	.get("/settings/email", async (c) => {
		requireInstanceAdmin(c);
		return c.json(toEmailSettings(await getInstanceSettings(c.var.db)));
	})
	.patch("/settings/email", async (c) => {
		requireInstanceAdmin(c);
		const input = validate(updateEmailSettingsInputSchema, await c.req.json());

		// Omitted from* fields keep their current values.
		const current = toEmailSettings(await getInstanceSettings(c.var.db));
		const emailFromAddress =
			input.emailFromAddress === undefined
				? current.emailFromAddress
				: input.emailFromAddress;
		// Enabling without a sender would make every invite fail at send time, so
		// require a from address to turn delivery on.
		if (input.emailEnabled && !emailFromAddress) {
			throw new AppError(
				"bad_request",
				"A from address is required to enable email delivery",
			);
		}
		const row = await upsertInstanceSettings(c.var.db, {
			emailEnabled: input.emailEnabled,
			emailFromAddress,
			emailFromName:
				input.emailFromName === undefined
					? current.emailFromName
					: input.emailFromName,
		});
		return c.json(toEmailSettings(row));
	})
	.get("/settings/oauth", async (c) => {
		requireInstanceAdmin(c);
		return c.json(toOauthSettings(c.env, await getInstanceSettings(c.var.db)));
	})
	.patch("/settings/oauth", async (c) => {
		const { user: actor } = requireInstanceAdmin(c);
		const input = validate(updateOauthSettingsInputSchema, await c.req.json());

		// Turning on a provider without credentials would surface a broken button,
		// so reject it (mirrors the email "from address required to enable" rule).
		// One left on after its credentials were removed doesn't block the rest.
		if (input.googleOAuthEnabled && !oauthProviderConfigured(c.env, "google")) {
			throw new AppError(
				"bad_request",
				"Google OAuth credentials are not configured on this instance",
			);
		}
		if (input.githubOAuthEnabled && !oauthProviderConfigured(c.env, "github")) {
			throw new AppError(
				"bad_request",
				"GitHub OAuth credentials are not configured on this instance",
			);
		}

		// Omitted fields keep their current values.
		const current = await getInstanceSettings(c.var.db);
		const before = signInConfig(c.env, current).usable;
		const next = {
			googleOAuthEnabled:
				input.googleOAuthEnabled ?? current?.googleOAuthEnabled ?? false,
			githubOAuthEnabled:
				input.githubOAuthEnabled ?? current?.githubOAuthEnabled ?? false,
			passwordEnabled:
				input.passwordEnabled ?? current?.passwordEnabled ?? true,
			googleAllowedDomains: normalizeAllowedDomains(
				input.googleAllowedDomains ?? current?.googleAllowedDomains ?? [],
			),
		};
		const providersOff = !before.google && !before.github;
		const after = signInConfig(c.env, next).usable;
		// Password sign-in that is on only because no provider was usable stays on
		// when one is turned on again: turning it off is its own decision.
		if (
			providersOff &&
			!after.password &&
			input.passwordEnabled === undefined
		) {
			next.passwordEnabled = true;
		}

		// Nobody may be locked out by going without passwords.
		const turnsPasswordOff = before.password && input.passwordEnabled === false;
		const losesProvider =
			(before.google && !after.google) || (before.github && !after.github);
		if (!next.passwordEnabled && (turnsPasswordOff || losesProvider)) {
			const { providers: linked } = await getSignInMethodsForUser(
				c.var.db,
				actor.id,
			);
			const block = passwordlessBlock(after, linked);
			if (block) {
				throw new AppError(
					"conflict",
					block === "no_provider"
						? "Without password sign-in, Google or GitHub must stay on"
						: "Without password sign-in, you need a Google or GitHub account that is on, added to your own account",
				);
			}
		}

		const row = await upsertInstanceOauthSettings(c.var.db, next);
		return c.json(toOauthSettings(c.env, row));
	});
