import { describe, expect, it } from "vitest";

import { mapAgentSessionIngest } from "./agent-session-ingest";
import {
	type AiAgentSummary,
	aiAgentAccount,
	aiAgentAccountKey,
	aiAgentDisplayName,
} from "./ai-agent";

describe("aiAgentAccountKey", () => {
	it("keys a Claude Code seat by its account uuid, never by its plan", () => {
		expect(
			aiAgentAccountKey("claude_code", { accountUuid: "u-1", plan: "team" }),
		).toBe("seat:u-1");
		expect(
			aiAgentAccountKey("claude_code", { accountUuid: "u-1", plan: "max" }),
		).toBe("seat:u-1");
	});

	it("gathers Claude Code activity without a seat into the API-key agent", () => {
		expect(aiAgentAccountKey("claude_code", { provider: "bedrock" })).toBe(
			"api_key",
		);
		expect(aiAgentAccountKey("claude_code", { organizationId: "org-1" })).toBe(
			"api_key",
		);
	});

	it("keys a Codex seat by its account id, and API-key use by its auth mode", () => {
		expect(
			aiAgentAccountKey("codex", { accountId: "ws-1", authMode: "Chatgpt" }),
		).toBe("seat:ws-1");
		expect(aiAgentAccountKey("codex", { authMode: "ApiKey" })).toBe("api_key");
	});

	it("sends activity without account facts to the unknown agent", () => {
		expect(aiAgentAccountKey("claude_code", null)).toBe("unknown");
		expect(aiAgentAccountKey("claude_code", { plan: "pro" })).toBe("unknown");
		expect(aiAgentAccountKey("codex", { plan: "plus" })).toBe("unknown");
	});

	it("reads a key back as its kind and account id", () => {
		expect(aiAgentAccount("seat:u-1")).toEqual({
			kind: "seat",
			accountId: "u-1",
		});
		expect(aiAgentAccount("api_key")).toEqual({
			kind: "api_key",
			accountId: null,
		});
		expect(aiAgentAccount("unknown")).toEqual({
			kind: "unknown",
			accountId: null,
		});
	});
});

describe("re-read account facts", () => {
	it("maps the re-read account onto the facts OTel reports for each product", () => {
		const claude = mapAgentSessionIngest({
			product: "claude_code",
			productSessionId: "s1",
			account: { id: "u-1" },
		});
		expect(claude.batch.providerAccount).toEqual({ accountUuid: "u-1" });
		const codex = mapAgentSessionIngest({
			product: "codex",
			productSessionId: "c1",
			account: { id: "ws-1", plan: "self_serve_business_prolite" },
		});
		expect(codex.batch.providerAccount).toEqual({
			accountId: "ws-1",
			plan: "self_serve_business_prolite",
		});
		expect(
			mapAgentSessionIngest({ product: "codex", productSessionId: "c1" }).batch
				.providerAccount,
		).toBeNull();
	});
});

describe("aiAgentDisplayName", () => {
	const agent = (over: Partial<AiAgentSummary>): AiAgentSummary => ({
		id: "a1",
		product: "claude_code",
		kind: "seat",
		name: null,
		ordinal: null,
		...over,
	});

	it("builds a name from the product and the kind", () => {
		expect(aiAgentDisplayName(agent({}))).toBe("Claude Code");
		expect(aiAgentDisplayName(agent({ ordinal: 1 }))).toBe("Claude Code");
		expect(aiAgentDisplayName(agent({ product: "codex", ordinal: 2 }))).toBe(
			"Codex 2",
		);
		expect(aiAgentDisplayName(agent({ kind: "api_key" }))).toBe(
			"Claude Code - API",
		);
		expect(aiAgentDisplayName(agent({ kind: "unknown" }))).toBe(
			"Claude Code - Unknown",
		);
	});

	it("prefers the name the agent's user gave it", () => {
		expect(aiAgentDisplayName(agent({ name: "Night shift" }))).toBe(
			"Night shift",
		);
	});
});
