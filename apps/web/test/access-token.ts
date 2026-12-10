// Mints Cloudflare Access application tokens for tests: a fresh RS256 key
// pair per team, and tokens signed with it (or not) carrying any claims.

function base64url(bytes: Uint8Array): string {
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary)
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/, "");
}

const encodeJson = (value: unknown) =>
	base64url(new TextEncoder().encode(JSON.stringify(value)));

export interface TestAccessTeam {
	issuer: string;
	aud: string;
	kid: string;
	publicJwk: JsonWebKey & { kid: string };
	sign(
		claims: Record<string, unknown>,
		header?: Record<string, unknown>,
	): Promise<string>;
}

let teams = 0;

/** A team with its own issuer (so cached keys never cross tests). */
export async function createAccessTeam(): Promise<TestAccessTeam> {
	teams += 1;
	const issuer = `https://team-${teams}-${crypto.randomUUID().slice(0, 8)}.cloudflareaccess.com`;
	const kid = `kid-${teams}`;
	const pair = (await crypto.subtle.generateKey(
		{
			name: "RSASSA-PKCS1-v1_5",
			modulusLength: 2048,
			publicExponent: new Uint8Array([1, 0, 1]),
			hash: "SHA-256",
		},
		true,
		["sign", "verify"],
	)) as CryptoKeyPair;
	const publicJwk = {
		...((await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey),
		kid,
	};
	return {
		issuer,
		aud: "test-aud",
		kid,
		publicJwk,
		async sign(claims, header = {}) {
			const head = encodeJson({ alg: "RS256", kid, typ: "JWT", ...header });
			const body = encodeJson(claims);
			const signature = await crypto.subtle.sign(
				"RSASSA-PKCS1-v1_5",
				pair.privateKey,
				new TextEncoder().encode(`${head}.${body}`),
			);
			return `${head}.${body}.${base64url(new Uint8Array(signature))}`;
		},
	};
}

/** Claims Access would issue for `email`, valid for an hour from `now`. */
export function accessClaims(
	team: Pick<TestAccessTeam, "issuer" | "aud">,
	email: string,
	now = Date.now(),
): Record<string, unknown> {
	const seconds = Math.floor(now / 1000);
	return {
		aud: [team.aud],
		email,
		exp: seconds + 3600,
		iat: seconds,
		nbf: seconds,
		iss: team.issuer,
		sub: crypto.randomUUID(),
		type: "app",
	};
}
