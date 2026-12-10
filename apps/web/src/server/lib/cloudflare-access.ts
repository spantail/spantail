// Signing in through Cloudflare Access (#397). When an instance sits behind an
// Access application and its operator sets CF_ACCESS_TEAM_DOMAIN and
// CF_ACCESS_AUD, the Worker trusts the application token Access adds to each
// request it lets through — only after verifying it, since a path Access
// bypasses (or any other way in) can carry a forged header. See
// https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/

/** The Access application an instance trusts, or null when unset. */
export interface AccessConfig {
	/** The team domain's origin, e.g. https://acme.cloudflareaccess.com. */
	issuer: string;
	/** The Access application's AUD tag. */
	aud: string;
}

export interface AccessEnv {
	CF_ACCESS_TEAM_DOMAIN?: string;
	CF_ACCESS_AUD?: string;
}

/** The request header Access sets to the application token. */
export const ACCESS_TOKEN_HEADER = "cf-access-jwt-assertion";

/** Access sign-in is on only when both settings are present. */
export function accessConfig(env: AccessEnv): AccessConfig | null {
	const team = env.CF_ACCESS_TEAM_DOMAIN?.trim();
	const aud = env.CF_ACCESS_AUD?.trim();
	if (!team || !aud) return null;
	// Accept the bare domain or its URL.
	const host = team.replace(/^https?:\/\//, "").replace(/\/+$/, "");
	return { issuer: `https://${host}`, aud };
}

/** Who Access signed in, and until when its token holds. */
export interface AccessIdentity {
	email: string;
	expiresAt: Date;
}

type Jwk = JsonWebKey & { kid?: string };

/** Fetches a team's signing keys (a JWKS). */
export type FetchAccessKeys = (issuer: string) => Promise<Jwk[]>;

export const fetchAccessKeys: FetchAccessKeys = async (issuer) => {
	const res = await fetch(`${issuer}/cdn-cgi/access/certs`);
	if (!res.ok) throw new Error(`Access certs answered ${res.status}`);
	const body = (await res.json()) as { keys?: Jwk[] };
	return body.keys ?? [];
};

// Keys per team, kept for an hour. Access rotates them every six weeks and
// keeps the previous key valid for seven days; a token signed by a key not
// cached yet triggers one refetch.
const KEYS_TTL_MS = 60 * 60 * 1000;
const keyCache = new Map<string, { keys: Jwk[]; fetchedAt: number }>();

async function signingKey(
	issuer: string,
	kid: string,
	now: number,
	fetchKeys: FetchAccessKeys,
): Promise<Jwk | undefined> {
	const cached = keyCache.get(issuer);
	const fresh = cached && now - cached.fetchedAt < KEYS_TTL_MS;
	const hit = fresh ? cached.keys.find((k) => k.kid === kid) : undefined;
	if (hit) return hit;
	const keys = await fetchKeys(issuer);
	keyCache.set(issuer, { keys, fetchedAt: now });
	return keys.find((k) => k.kid === kid);
}

function decodeSegment(segment: string): Uint8Array {
	const base64 = segment.replace(/-/g, "+").replace(/_/g, "/");
	const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
	return Uint8Array.from(atob(padded), (ch) => ch.charCodeAt(0));
}

function decodeJson(segment: string): Record<string, unknown> | null {
	try {
		const value: unknown = JSON.parse(
			new TextDecoder().decode(decodeSegment(segment)),
		);
		return value && typeof value === "object"
			? (value as Record<string, unknown>)
			: null;
	} catch {
		return null;
	}
}

/**
 * Verifies an Access application token: an RS256 signature by one of the
 * team's keys, this team as the issuer, this application in the audience, and
 * a current validity window. Returns the signed-in email, or null for any
 * token that fails a check (a valid signature alone is not enough) or whose
 * team's keys cannot be fetched.
 */
export async function verifyAccessToken(
	token: string,
	config: AccessConfig,
	now = Date.now(),
	fetchKeys: FetchAccessKeys = fetchAccessKeys,
): Promise<AccessIdentity | null> {
	const parts = token.split(".");
	if (parts.length !== 3) return null;
	const [headerPart, payloadPart, signaturePart] = parts as [
		string,
		string,
		string,
	];
	const header = decodeJson(headerPart);
	const payload = decodeJson(payloadPart);
	if (!header || !payload) return null;
	if (header.alg !== "RS256" || typeof header.kid !== "string") return null;

	// Keys that cannot be fetched fail the token, never the request: the login
	// screen's other sign-in methods stay reachable.
	const jwk = await signingKey(config.issuer, header.kid, now, fetchKeys).catch(
		() => undefined,
	);
	if (!jwk) return null;
	let valid = false;
	try {
		const key = await crypto.subtle.importKey(
			"jwk",
			jwk,
			{ name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
			false,
			["verify"],
		);
		valid = await crypto.subtle.verify(
			"RSASSA-PKCS1-v1_5",
			key,
			decodeSegment(signaturePart),
			new TextEncoder().encode(`${headerPart}.${payloadPart}`),
		);
	} catch {
		return null;
	}
	if (!valid) return null;

	if (payload.iss !== config.issuer) return null;
	const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
	if (!aud.includes(config.aud)) return null;
	const seconds = now / 1000;
	if (typeof payload.exp !== "number" || payload.exp <= seconds) return null;
	if (typeof payload.nbf === "number" && payload.nbf > seconds) return null;
	if (typeof payload.email !== "string" || !payload.email.includes("@"))
		return null;
	return {
		email: payload.email.toLowerCase(),
		expiresAt: new Date(payload.exp * 1000),
	};
}
