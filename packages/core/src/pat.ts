export const PAT_PREFIX = "spantail_pat_";
/**
 * V1 agent access token, retired in v2: recognized only so the server can
 * answer it with 410 instead of a generic 401.
 */
export const AAT_PREFIX = "spantail_aat_";
/**
 * User ingest token: a write-only credential a machine receives when it
 * connects. It belongs to a user and carries that user's agent activity.
 */
export const UIT_PREFIX = "spantail_uit_";
/**
 * Device API token: the credential a signed-in machine's CLI uses for the
 * REST API (commands and `spantail mcp`). Issued together with the machine's
 * ingest token, held by the same signed-in device, and revoked with it.
 */
export const DAT_PREFIX = "spantail_dat_";
/**
 * OAuth access and refresh tokens, issued by Spantail's authorization server to
 * a client the user approved on the consent screen (an MCP client, for
 * example). The prefixes mark them for secret scanners and route a Bearer
 * value to the OAuth check.
 */
export const OAT_PREFIX = "spantail_oat_";
export const ORT_PREFIX = "spantail_ort_";
/**
 * OAuth client secret: what a server app an instance admin registered signs
 * in to the token endpoint with. Shown once, when it is issued.
 */
export const OCS_PREFIX = "spantail_ocs_";
/** Device code: the secret a connecting client polls with (never a credential). */
const DEVICE_CODE_PREFIX = "spantail_dc_";

const PAT_PATTERN = tokenPattern(PAT_PREFIX);
const UIT_PATTERN = tokenPattern(UIT_PREFIX);
const DAT_PATTERN = tokenPattern(DAT_PREFIX);

/** `<prefix>` + exactly 43 base64url chars (32 random bytes, unpadded). */
function tokenPattern(prefix: string): RegExp {
	const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return new RegExp(`^${escaped}[A-Za-z0-9_-]{43}$`);
}

/** Generates a token: `<prefix>` + 32 random bytes, base64url. */
function generateToken(prefix: string): string {
	const bytes = crypto.getRandomValues(new Uint8Array(32));
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	const base64url = btoa(binary)
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replace(/=+$/, "");
	return `${prefix}${base64url}`;
}

/** SHA-256 hex digest of a token; only the hash is ever stored. */
export async function hashToken(token: string): Promise<string> {
	const digest = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(token),
	);
	return Array.from(new Uint8Array(digest), (b) =>
		b.toString(16).padStart(2, "0"),
	).join("");
}

/** Back-compat alias; hashing is identical for every token kind. */
export const hashPat = hashToken;

export function generatePat(): string {
	return generateToken(PAT_PREFIX);
}

export function isPatFormat(value: string): boolean {
	return PAT_PATTERN.test(value);
}

export function generateUserIngestToken(): string {
	return generateToken(UIT_PREFIX);
}

export function isUserIngestTokenFormat(value: string): boolean {
	return UIT_PATTERN.test(value);
}

export function generateDeviceApiToken(): string {
	return generateToken(DAT_PREFIX);
}

export function isDeviceApiTokenFormat(value: string): boolean {
	return DAT_PATTERN.test(value);
}

export function generateConnectDeviceCode(): string {
	return generateToken(DEVICE_CODE_PREFIX);
}
