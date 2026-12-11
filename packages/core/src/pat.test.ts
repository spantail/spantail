import { expect, it } from "vitest";

import {
	generateDeviceApiToken,
	generateUserIngestToken,
	hashToken,
	isDeviceApiTokenFormat,
	isUserIngestTokenFormat,
} from "./pat";

it("generates user ingest tokens in the documented format", () => {
	const token = generateUserIngestToken();
	expect(token.startsWith("spantail_uit_")).toBe(true);
	expect(isUserIngestTokenFormat(token)).toBe(true);
	expect(generateUserIngestToken()).not.toBe(token);
});

it("rejects malformed tokens", () => {
	expect(isUserIngestTokenFormat("spantail_uit_short")).toBe(false);
	expect(
		isUserIngestTokenFormat(
			"other_prefix_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
		),
	).toBe(false);
	expect(isUserIngestTokenFormat("")).toBe(false);
});

it("hashes deterministically to sha-256 hex", async () => {
	// Known vector: sha256("abc")
	expect(await hashToken("abc")).toBe(
		"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
	);
	expect(await hashToken("abc")).toBe(await hashToken("abc"));
});

it("keeps ingest tokens and device API tokens apart", () => {
	expect(isDeviceApiTokenFormat(generateUserIngestToken())).toBe(false);
	expect(isUserIngestTokenFormat(generateDeviceApiToken())).toBe(false);
});
