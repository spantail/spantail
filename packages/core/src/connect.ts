import { z } from "zod";

import { machineNameSchema } from "./token";

/**
 * Connecting a machine is a device-authorization flow: the client starts a
 * request and shows its user code; the user approves that code in the browser
 * at `/connect`; the client polls with its device code and receives, once,
 * the two credentials the signed-in device holds: the write-only ingest token
 * its agents send activity with, and the API token its CLI uses.
 */

/** How long a connect request waits for approval. */
export const CONNECT_REQUEST_TTL_SECONDS = 10 * 60;
/** The minimum polling interval a client is told to keep. */
export const CONNECT_POLL_INTERVAL_SECONDS = 5;

// Consonants only (no vowels, no look-alikes), so a code never spells a word
// and reads unambiguously aloud and on screen.
const USER_CODE_ALPHABET = "BCDFGHJKLMNPQRSTVWXZ";
const USER_CODE_LENGTH = 8;

/** A user code, shown as `XXXX-XXXX`. */
export function generateConnectUserCode(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(USER_CODE_LENGTH));
	let code = "";
	for (const byte of bytes) {
		// 20 divides 240, so rejecting bytes >= 240 keeps the draw uniform; a
		// rejected byte is replaced by a fresh one.
		let b = byte;
		while (b >= 240) b = crypto.getRandomValues(new Uint8Array(1))[0] ?? 0;
		code += USER_CODE_ALPHABET[b % USER_CODE_ALPHABET.length];
	}
	return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/**
 * Normalizes what a user typed or pasted into the canonical `XXXX-XXXX`, or
 * returns null when it cannot be a user code.
 */
export function normalizeConnectUserCode(input: string): string | null {
	const raw = input.toUpperCase().replace(/[\s-]/g, "");
	if (raw.length !== USER_CODE_LENGTH) return null;
	for (const ch of raw) if (!USER_CODE_ALPHABET.includes(ch)) return null;
	return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

export const startConnectInputSchema = z.strictObject({
	machineName: machineNameSchema,
	/**
	 * The machine's current user ingest token, when it is reconnecting. That
	 * token is revoked once the new one is issued, so the machine is listed
	 * once. Without it, an earlier token stays listed until the user revokes it.
	 */
	currentToken: z.string().max(200).optional(),
});
export type StartConnectInput = z.infer<typeof startConnectInputSchema>;

export const connectStartSchema = z.object({
	/** Secret the client keeps and polls with; never shown to the user. */
	deviceCode: z.string(),
	/** Short code the user compares in the browser. */
	userCode: z.string(),
	/** Where the user approves the request. */
	verificationUri: z.string(),
	/** The same page with the user code filled in. */
	verificationUriComplete: z.string(),
	expiresIn: z.number().int(),
	interval: z.number().int(),
});
export type ConnectStart = z.infer<typeof connectStartSchema>;

export const pollConnectInputSchema = z.strictObject({
	deviceCode: z.string().min(1).max(200),
});
export type PollConnectInput = z.infer<typeof pollConnectInputSchema>;

/**
 * A poll answers `pending` until the user approves, then `connected` with the
 * device's credentials exactly once. A denied request answers 403, an unknown or expired one
 * 404.
 */
export const connectPollResultSchema = z.discriminatedUnion("status", [
	z.object({ status: z.literal("pending") }),
	z.object({
		status: z.literal("connected"),
		/**
		 * The write-only ingest token the agents send activity with; returned
		 * once and never again.
		 */
		ingestToken: z.string(),
		/**
		 * The API token the CLI (commands and `spantail mcp`) acts as the user
		 * with; returned once and never again. It never goes to the agents.
		 */
		apiToken: z.string(),
		machineName: machineNameSchema,
		user: z.object({ id: z.string(), name: z.string() }),
	}),
]);
export type ConnectPollResult = z.infer<typeof connectPollResultSchema>;

/** What the approval page shows for a pending request. */
export const connectRequestSchema = z.object({
	userCode: z.string(),
	machineName: machineNameSchema,
	expiresAt: z.string(),
});
export type ConnectRequest = z.infer<typeof connectRequestSchema>;
