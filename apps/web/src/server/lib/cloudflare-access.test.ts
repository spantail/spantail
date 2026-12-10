import { describe, expect, it } from "vitest";

import { accessClaims, createAccessTeam } from "../../../test/access-token";
import { accessConfig, verifyAccessToken } from "./cloudflare-access";

describe("accessConfig", () => {
	it("is on only with both settings, and takes a bare domain or a URL", () => {
		expect(accessConfig({})).toBeNull();
		expect(
			accessConfig({ CF_ACCESS_TEAM_DOMAIN: "acme.cloudflareaccess.com" }),
		).toBeNull();
		expect(
			accessConfig({
				CF_ACCESS_TEAM_DOMAIN: "https://acme.cloudflareaccess.com/",
				CF_ACCESS_AUD: " aud ",
			}),
		).toEqual({ issuer: "https://acme.cloudflareaccess.com", aud: "aud" });
	});
});

describe("verifyAccessToken", () => {
	async function setUp() {
		const team = await createAccessTeam();
		const config = { issuer: team.issuer, aud: team.aud };
		let fetches = 0;
		const fetchKeys = async () => {
			fetches += 1;
			return [team.publicJwk];
		};
		const verify = (token: string, now = Date.now()) =>
			verifyAccessToken(token, config, now, fetchKeys);
		return { team, verify, fetchCount: () => fetches };
	}

	it("returns the email and expiry of a valid token", async () => {
		const { team, verify } = await setUp();
		const claims = accessClaims(team, "Alice@Example.com");
		const identity = await verify(await team.sign(claims));
		expect(identity).toEqual({
			email: "alice@example.com",
			expiresAt: new Date((claims.exp as number) * 1000),
		});
	});

	it("caches the team's keys", async () => {
		const { team, verify, fetchCount } = await setUp();
		await verify(await team.sign(accessClaims(team, "a@example.com")));
		await verify(await team.sign(accessClaims(team, "b@example.com")));
		expect(fetchCount()).toBe(1);
	});

	it("rejects a token for another application or team", async () => {
		const { team, verify } = await setUp();
		const claims = accessClaims(team, "a@example.com");
		expect(
			await verify(await team.sign({ ...claims, aud: ["other"] })),
		).toBeNull();
		expect(
			await verify(
				await team.sign({
					...claims,
					iss: "https://evil.cloudflareaccess.com",
				}),
			),
		).toBeNull();
	});

	it("rejects an expired or not-yet-valid token", async () => {
		const { team, verify } = await setUp();
		const now = Date.now();
		const claims = accessClaims(team, "a@example.com", now);
		const token = await team.sign(claims);
		expect(await verify(token, now + 3601_000)).toBeNull();
		expect(await verify(token, now - 60_000)).toBeNull();
	});

	it("rejects a token signed by another key, an unknown key, or no algorithm", async () => {
		const { team, verify } = await setUp();
		const other = await createAccessTeam();
		const claims = accessClaims(team, "a@example.com");
		// Same kid, another key: the signature does not verify.
		expect(
			await verify(await other.sign(claims, { kid: team.kid })),
		).toBeNull();
		expect(
			await verify(await team.sign(claims, { kid: "unknown" })),
		).toBeNull();
		const [head, body] = (await team.sign(claims)).split(".");
		const none = btoa(JSON.stringify({ alg: "none", kid: team.kid }))
			.replace(/=+$/, "")
			.replace(/\+/g, "-")
			.replace(/\//g, "_");
		expect(await verify(`${none}.${body}.`)).toBeNull();
		expect(await verify(`${head}.${body}`)).toBeNull();
		expect(await verify("")).toBeNull();
	});

	it("rejects a token without an email", async () => {
		const { team, verify } = await setUp();
		const { email: _, ...claims } = accessClaims(team, "a@example.com");
		expect(await verify(await team.sign(claims))).toBeNull();
	});

	it("fails the token, not the request, when the keys cannot be fetched", async () => {
		const team = await createAccessTeam();
		const config = { issuer: team.issuer, aud: team.aud };
		const token = await team.sign(accessClaims(team, "a@example.com"));
		const failing = async () => {
			throw new Error("certs unavailable");
		};
		expect(
			await verifyAccessToken(token, config, Date.now(), failing),
		).toBeNull();
	});
});
