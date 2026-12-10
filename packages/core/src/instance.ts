import { z } from "zod";

/** Instance-wide email delivery settings (Cloudflare Email Service). */
export const emailSettingsSchema = z.object({
	emailEnabled: z.boolean(),
	emailFromAddress: z.email().nullable(),
	emailFromName: z.string().max(100).nullable(),
});
export type EmailSettings = z.infer<typeof emailSettingsSchema>;

export const updateEmailSettingsInputSchema = z.strictObject({
	emailEnabled: z.boolean(),
	// Optional so callers can update one field at a time; the API requires a
	// from address to be present when enabling delivery.
	emailFromAddress: z.email().nullable().optional(),
	emailFromName: z.string().max(100).nullable().optional(),
});
export type UpdateEmailSettingsInput = z.infer<
	typeof updateEmailSettingsInputSchema
>;

/**
 * The instance's version standing, from a best-effort check against upstream
 * GitHub releases (folded into `GET /instance` for signed-in callers):
 * `current` is the running build's version, `latest` the newest upstream release
 * tag (null when the check is unavailable), and `updateAvailable` whether an
 * upgrade exists.
 */
export const instanceVersionSchema = z.object({
	current: z.string(),
	latest: z.string().nullable(),
	updateAvailable: z.boolean(),
});
export type InstanceVersion = z.infer<typeof instanceVersionSchema>;

/** Social login providers an instance admin can enable. */
export const oauthProviderSchema = z.enum(["google", "github"]);
export type OauthProvider = z.infer<typeof oauthProviderSchema>;

/** Per-provider state in the admin OAuth settings view. */
export const oauthProviderStatusSchema = z.object({
	enabled: z.boolean(),
	// Whether this deployment has the provider's client id + secret configured
	// in the environment. A provider cannot be enabled while unconfigured.
	configured: z.boolean(),
});
export type OauthProviderStatus = z.infer<typeof oauthProviderStatusSchema>;

/**
 * Admin-only projection of the instance's social login configuration. Secrets
 * never leave the environment; this only reports toggles, whether the runtime
 * has credentials, and the Google domain allowlist.
 */
export const oauthSettingsSchema = z.object({
	google: oauthProviderStatusSchema,
	github: oauthProviderStatusSchema,
	// Google Workspace domains whose users may self-join (auto-provision) via
	// Google sign-in without an invitation. Empty = no self-join: every member
	// must be invited. Out-of-domain Google users can still join by invitation.
	googleAllowedDomains: z.array(z.string()),
});
export type OauthSettings = z.infer<typeof oauthSettingsSchema>;

export const updateOauthSettingsInputSchema = z.strictObject({
	googleOAuthEnabled: z.boolean().optional(),
	githubOAuthEnabled: z.boolean().optional(),
	googleAllowedDomains: z.array(z.string().max(253)).max(100).optional(),
});
export type UpdateOauthSettingsInput = z.infer<
	typeof updateOauthSettingsInputSchema
>;

/**
 * `GET /instance`: what a client needs to know about the instance. Public, so
 * the login, invitation, and forgot-password screens can read it signed out.
 */
/** Where a browser signs in through Cloudflare Access (#397). */
export const ACCESS_SIGN_IN_PATH = "/auth/access";
/**
 * Set on a signed-out API answer (401) to the path where the browser signs in
 * again, when that is not the login screen (Cloudflare Access).
 */
export const SIGN_IN_HEADER = "x-spantail-sign-in";

export const instanceSchema = z.object({
	/** The running build's version. */
	version: z.string(),
	/** Whether the instance can deliver email (self-service password recovery). */
	emailEnabled: z.boolean(),
	/**
	 * Social login buttons to offer: a provider is on only when an admin enabled
	 * it and the runtime has its credentials.
	 */
	authProviders: z.object({
		google: z.boolean(),
		github: z.boolean(),
		// Signing in through Cloudflare Access: on when the operator set the
		// Access application the instance sits behind (#397).
		cloudflareAccess: z.boolean(),
	}),
	// True only before the instance is claimed (no users yet). The login screen
	// shows the one-time sign-up form to bootstrap the first super-admin; once a
	// user exists, public sign-up is closed and the form is hidden.
	selfSignupAvailable: z.boolean(),
	// Signed-in callers only. The update check reaches out to GitHub, so it
	// never runs for an anonymous request.
	githubAppEnabled: z.boolean().optional(),
	/** Newest upstream release tag; null when the check is unavailable. */
	latestVersion: z.string().nullable().optional(),
	updateAvailable: z.boolean().optional(),
});
export type Instance = z.infer<typeof instanceSchema>;

/**
 * Normalizes a raw domain allowlist for storage: lowercases, trims, strips a
 * leading "@", drops blanks, and de-duplicates while preserving order. The
 * admin UI accepts free-form text (newline/comma separated) so we tidy here.
 */
export function normalizeAllowedDomains(domains: string[]): string[] {
	const seen = new Set<string>();
	const out: string[] = [];
	for (const raw of domains) {
		const domain = raw.trim().toLowerCase().replace(/^@/, "");
		if (domain && !seen.has(domain)) {
			seen.add(domain);
			out.push(domain);
		}
	}
	return out;
}

/**
 * Whether an email's domain may self-join (auto-provision) via Google sign-in.
 * An empty list means no domain self-joins — every member must be invited.
 * Matching is exact on the part after "@" (case insensitive); subdomains are
 * not implicitly allowed.
 */
export function isSelfJoinDomain(
	email: string,
	allowedDomains: string[],
): boolean {
	if (allowedDomains.length === 0) return false;
	const domain = email.split("@").pop()?.toLowerCase();
	if (!domain) return false;
	return normalizeAllowedDomains(allowedDomains).includes(domain);
}
