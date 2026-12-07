import type { AiAgentSummary } from "@spantail/core";
import { describe, expect, it } from "vitest";

import i18n from "@/i18n";

import { aiAgentName } from "./ai-agent-label";

const agent = (over: Partial<AiAgentSummary>): AiAgentSummary => ({
	id: "a1",
	product: "claude_code",
	kind: "seat",
	name: null,
	ordinal: null,
	...over,
});

describe("aiAgentName", () => {
	// Built names are English in every locale.
	it.each(["en", "ja"])("builds the same name in %s", (lng) => {
		const t = i18n.getFixedT(lng);
		expect(aiAgentName(t, agent({}))).toBe("Claude Code");
		expect(aiAgentName(t, agent({ ordinal: 1 }))).toBe("Claude Code");
		expect(aiAgentName(t, agent({ product: "codex", ordinal: 2 }))).toBe(
			"Codex 2",
		);
		expect(aiAgentName(t, agent({ kind: "api_key" }))).toBe(
			"Claude Code - API",
		);
		expect(aiAgentName(t, agent({ kind: "unknown" }))).toBe(
			"Claude Code - Unknown",
		);
	});

	it("prefers the name the agent's user gave it", () => {
		expect(
			aiAgentName(i18n.getFixedT("ja"), agent({ name: "Night shift" })),
		).toBe("Night shift");
	});
});
