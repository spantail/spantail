import { expect, it } from "vitest";

import { generateConnectUserCode, normalizeConnectUserCode } from "./connect";

it("generates XXXX-XXXX user codes without vowels", () => {
	for (let i = 0; i < 50; i++) {
		expect(generateConnectUserCode()).toMatch(
			/^[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}$/,
		);
	}
});

it("normalizes a typed or pasted user code", () => {
	expect(normalizeConnectUserCode("bcdf-ghjk")).toBe("BCDF-GHJK");
	expect(normalizeConnectUserCode(" BCDF GHJK ")).toBe("BCDF-GHJK");
	expect(normalizeConnectUserCode("BCDFGHJK")).toBe("BCDF-GHJK");
	expect(normalizeConnectUserCode("ABCD-EFGH")).toBeNull();
	expect(normalizeConnectUserCode("BCD")).toBeNull();
	expect(normalizeConnectUserCode("")).toBeNull();
});
