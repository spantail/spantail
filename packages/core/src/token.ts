import { z } from "zod";

export const tokenScopeSchema = z.enum(["read", "write", "admin"]);
export type TokenScope = z.infer<typeof tokenScopeSchema>;

/** The scopes in display order, as the approval form offers them. */
export const TOKEN_SCOPES = tokenScopeSchema.options;

/**
 * The scopes a person approves for a credential: at least one, each once,
 * in display order.
 */
export const grantedScopesSchema = z
	.array(tokenScopeSchema)
	.min(1)
	.transform((scopes) => TOKEN_SCOPES.filter((s) => scopes.includes(s)));

/**
 * The most workspace-and-project entries one credential's selection holds,
 * so a selection stays a bounded set of rows.
 */
export const MAX_ACCESS_SELECTION_ENTRIES = 200;

/**
 * What a credential a person approved in the browser (a signed-in device, an
 * MCP client, or an OAuth app) may reach, as they choose it: everything they
 * can reach (`all`, which includes workspaces and projects added later), or
 * only the selected workspaces, each whole (`projectIds: null`, its projects
 * added later and its data without a project included) or only some of its
 * projects. It only narrows: a credential never reaches what its person
 * cannot. See docs/permissions.md (Credentials).
 */
export const CREDENTIAL_ACCESS_MODES = ["all", "selected"] as const;
export type CredentialAccessMode = (typeof CREDENTIAL_ACCESS_MODES)[number];

export const credentialAccessInputSchema = z
	.discriminatedUnion("mode", [
		z.strictObject({ mode: z.literal("all") }),
		z.strictObject({
			mode: z.literal("selected"),
			workspaces: z
				.array(
					z.strictObject({
						workspaceId: z.string().min(1),
						projectIds: z.array(z.string().min(1)).min(1).nullable(),
					}),
				)
				.min(1),
		}),
	])
	.superRefine((access, ctx) => {
		if (access.mode === "all") return;
		const ids = access.workspaces.map((w) => w.workspaceId);
		if (new Set(ids).size !== ids.length) {
			ctx.addIssue({
				code: "custom",
				path: ["workspaces"],
				message: "A workspace is listed more than once",
			});
		}
		const entries = access.workspaces.reduce(
			(n, w) => n + (w.projectIds?.length ?? 1),
			0,
		);
		if (entries > MAX_ACCESS_SELECTION_ENTRIES) {
			ctx.addIssue({
				code: "custom",
				path: ["workspaces"],
				message: `Select at most ${MAX_ACCESS_SELECTION_ENTRIES} workspaces and projects`,
			});
		}
	});
export type CredentialAccessInput = z.infer<typeof credentialAccessInputSchema>;

/**
 * A credential's access as Settings lists it, with names. `projects: null` is
 * a whole workspace. `reachesNothing` is set when none of the selection is
 * still within what the person can reach (they left the workspaces, or the
 * projects were deleted), so the person can reconfigure or revoke it.
 */
export const credentialAccessSchema = z.discriminatedUnion("mode", [
	z.object({ mode: z.literal("all") }),
	z.object({
		mode: z.literal("selected"),
		workspaces: z.array(
			z.object({
				workspaceId: z.string(),
				name: z.string(),
				projects: z
					.array(z.object({ projectId: z.string(), name: z.string() }))
					.nullable(),
			}),
		),
		reachesNothing: z.boolean(),
	}),
]);
export type CredentialAccess = z.infer<typeof credentialAccessSchema>;

/**
 * Changes a credential's access from Settings. Its scopes are not edited
 * later: the person approves the credential again for that.
 */
export const updateCredentialAccessInputSchema = z.strictObject({
	access: credentialAccessInputSchema,
});
export type UpdateCredentialAccessInput = z.infer<
	typeof updateCredentialAccessInputSchema
>;

/**
 * What a person chooses when approving a credential in the browser: its
 * scopes (among those asked for) and its access.
 */
export const approveCredentialInputSchema = z.strictObject({
	scopes: grantedScopesSchema,
	access: credentialAccessInputSchema,
});
export type ApproveCredentialInput = z.input<
	typeof approveCredentialInputSchema
>;

/**
 * What the approval form offers in "Only selected": the workspaces the person
 * can reach with the scopes being approved, each with the projects they can
 * read in it. With `admin`, an instance admin reaches every workspace.
 */
export const accessOptionsSchema = z.array(
	z.object({
		id: z.string(),
		name: z.string(),
		projects: z.array(z.object({ id: z.string(), name: z.string() })),
	}),
);
export type AccessOptions = z.infer<typeof accessOptionsSchema>;

/** The machine a user ingest token was issued for, as the client names it. */
export const machineNameSchema = z.string().trim().min(1).max(100);

/**
 * What an ingest token was issued for: a machine its user signed in on, or an
 * environment where nobody can sign in (CI, for example), where the user
 * placed a token they issued in Settings. Both are the same write-only kind.
 */
export const INGEST_TOKEN_KINDS = ["machine", "environment"] as const;
export const ingestTokenKindSchema = z.enum(INGEST_TOKEN_KINDS);
export type IngestTokenKind = z.infer<typeof ingestTokenKindSchema>;

/** The expiry choices for an environment token, in days (null: none). */
export const ENVIRONMENT_TOKEN_EXPIRY_DAYS = [30, 90, 365] as const;

/** A user ingest token's metadata; the secret is never returned. */
export const userIngestTokenSchema = z.object({
	id: z.string(),
	kind: ingestTokenKindSchema,
	// The machine's name, or the label the user gave an environment token.
	machineName: machineNameSchema,
	lastUsedAt: z.string().nullable(),
	createdAt: z.string(),
	// Set on a revoked token, listed only with `includeRevoked=true`.
	revokedAt: z.string().nullable(),
	// When an environment token stops working; null: it does not expire.
	expiresAt: z.string().nullable(),
	// The user's agent sessions this machine's token carried.
	sessionCount: z.number().int().min(0),
	// A signed-in machine's API credential: the scopes approved for it and
	// what it may reach. Null for an environment token, which only sends.
	scopes: z.array(tokenScopeSchema).nullable(),
	access: credentialAccessSchema.nullable(),
});
export type UserIngestToken = z.infer<typeof userIngestTokenSchema>;

/**
 * Issues an environment token: a label, and an expiry in days (default 90;
 * null: none).
 */
export const createEnvironmentTokenInputSchema = z
	.strictObject({
		name: machineNameSchema,
		expiresInDays: z
			.literal(ENVIRONMENT_TOKEN_EXPIRY_DAYS)
			.nullable()
			.default(90),
	})
	.strict();
export type CreateEnvironmentTokenInput = z.input<
	typeof createEnvironmentTokenInputSchema
>;

/** An issued environment token: its metadata and its plaintext, shown once. */
export const createdEnvironmentTokenSchema = userIngestTokenSchema.extend({
	token: z.string(),
});
export type CreatedEnvironmentToken = z.infer<
	typeof createdEnvironmentTokenSchema
>;

/**
 * What a connected machine learns by checking its own user ingest token: whose
 * activity it sends, and which machine the token was issued for.
 */
export const ingestConnectionSchema = z.object({
	user: z.object({ id: z.string(), name: z.string() }),
	machineName: machineNameSchema,
});
export type IngestConnection = z.infer<typeof ingestConnectionSchema>;

/**
 * A connected app: a client the user approved on the consent screen to act as
 * them (an MCP client, for example), listed and revoked with their signed-in
 * devices. `clientHost` is the host of the client's metadata document, when it
 * identified itself with one.
 */
export const connectedAppSchema = z.object({
	id: z.string(),
	clientId: z.string(),
	name: z.string().nullable(),
	clientHost: z.string().nullable(),
	scopes: z.array(tokenScopeSchema),
	access: credentialAccessSchema,
	createdAt: z.string(),
	lastUsedAt: z.string().nullable(),
});
export type ConnectedApp = z.infer<typeof connectedAppSchema>;

/**
 * The host of an OAuth client's id when the id is its metadata document's
 * HTTPS URL (Client ID Metadata Document); null for any other id.
 */
export function oauthClientHost(clientId: string): string | null {
	if (!clientId.startsWith("https://")) return null;
	try {
		return new URL(clientId).host;
	} catch {
		return null;
	}
}

/**
 * The kinds of OAuth app an instance admin registers: a server app keeps a
 * secret and signs people in with the authorization code flow and PKCE; a
 * script app has no secret and signs in with the device authorization grant.
 */
export const OAUTH_APP_KINDS = ["server", "script"] as const;
export const oauthAppKindSchema = z.enum(OAUTH_APP_KINDS);
export type OAuthAppKind = z.infer<typeof oauthAppKindSchema>;

/**
 * An OAuth app an instance admin registered for the REST API. `scopes` are
 * the scopes it may request; `approvalCount` is how many people approved it.
 * Its secret is never returned after it is issued.
 */
export const oauthAppSchema = z.object({
	clientId: z.string(),
	name: z.string(),
	kind: oauthAppKindSchema,
	redirectUris: z.array(z.string()),
	scopes: z.array(tokenScopeSchema),
	createdAt: z.string(),
	approvalCount: z.number().int().min(0),
});
export type OAuthApp = z.infer<typeof oauthAppSchema>;

/**
 * Registers an OAuth app. A server app needs at least one redirect URL; a
 * script app takes none.
 */
export const createOAuthAppInputSchema = z
	.strictObject({
		name: z.string().trim().min(1).max(100),
		kind: oauthAppKindSchema,
		redirectUris: z.array(z.url()).max(10).default([]),
		scopes: z.array(tokenScopeSchema).min(1),
	})
	.superRefine((input, ctx) => {
		if (input.kind === "server" && input.redirectUris.length === 0) {
			ctx.addIssue({
				code: "custom",
				path: ["redirectUris"],
				message: "A server app needs at least one redirect URL",
			});
		}
		if (input.kind === "script" && input.redirectUris.length > 0) {
			ctx.addIssue({
				code: "custom",
				path: ["redirectUris"],
				message: "A script app takes no redirect URL",
			});
		}
	});
export type CreateOAuthAppInput = z.input<typeof createOAuthAppInputSchema>;

/**
 * A registered app, with a server app's secret: shown this once (and when
 * the admin issues a new one), never again.
 */
export const createdOAuthAppSchema = oauthAppSchema.extend({
	clientSecret: z.string().nullable(),
});
export type CreatedOAuthApp = z.infer<typeof createdOAuthAppSchema>;

/** A server app's new secret, replacing the old one. */
export const oauthAppSecretSchema = z.object({ clientSecret: z.string() });
export type OAuthAppSecret = z.infer<typeof oauthAppSecretSchema>;
