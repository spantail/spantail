import { z } from "zod";

export const tokenScopeSchema = z.enum(["read", "write", "admin"]);
export type TokenScope = z.infer<typeof tokenScopeSchema>;

export const apiTokenSchema = z.object({
	id: z.string(),
	name: z.string(),
	scopes: z.array(tokenScopeSchema).min(1),
	lastUsedAt: z.string().nullable(),
	expiresAt: z.string().nullable(),
	createdAt: z.string(),
});
export type ApiToken = z.infer<typeof apiTokenSchema>;

export const createTokenInputSchema = z.object({
	name: z.string().min(1).max(100),
	scopes: z.array(tokenScopeSchema).min(1),
	expiresInDays: z.number().int().min(1).max(3650).optional(),
});
export type CreateTokenInput = z.infer<typeof createTokenInputSchema>;

/** The machine a user ingest token was issued for, as the client names it. */
export const machineNameSchema = z.string().trim().min(1).max(100);

/** A user ingest token's metadata; the secret is never returned. */
export const userIngestTokenSchema = z.object({
	id: z.string(),
	machineName: machineNameSchema,
	lastUsedAt: z.string().nullable(),
	createdAt: z.string(),
	// Set on a revoked token, listed only with `includeRevoked=true`.
	revokedAt: z.string().nullable(),
	// The user's agent sessions this machine's token carried.
	sessionCount: z.number().int().min(0),
});
export type UserIngestToken = z.infer<typeof userIngestTokenSchema>;

/**
 * What a connected machine learns by checking its own user ingest token: whose
 * activity it sends, and which machine the token was issued for.
 */
export const ingestConnectionSchema = z.object({
	user: z.object({ id: z.string(), name: z.string() }),
	machineName: machineNameSchema,
});
export type IngestConnection = z.infer<typeof ingestConnectionSchema>;
