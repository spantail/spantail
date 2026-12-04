import { describe, expect, it } from "vitest";

import {
	agentSessionIngestInputSchema,
	agentSessionTitle,
	mapAgentSessionIngest,
} from "./agent-session-ingest";

describe("agentSessionTitle", () => {
	it("keeps one trimmed line of at most 200 characters", () => {
		expect(agentSessionTitle("  Fix the login bug  ")).toBe(
			"Fix the login bug",
		);
		expect(agentSessionTitle("x".repeat(200))).toBe("x".repeat(200));
	});

	it("drops, never cuts, a multi-line or overlong title", () => {
		expect(agentSessionTitle("Plan\nStep 1: read the code")).toBeNull();
		expect(agentSessionTitle("a\r\nb")).toBeNull();
		expect(agentSessionTitle("a b")).toBeNull();
		expect(agentSessionTitle("x".repeat(201))).toBeNull();
		expect(agentSessionTitle("   ")).toBeNull();
		expect(agentSessionTitle(undefined)).toBeNull();
	});
});

describe("agentSessionIngestInputSchema", () => {
	const base = { agent: "claude_code", sessionId: "s1" };

	it("rejects unknown fields, so no content can be sent", () => {
		expect(
			agentSessionIngestInputSchema.safeParse({ ...base, prompt: "x" }).success,
		).toBe(false);
	});

	it("requires the workspace with a project", () => {
		expect(
			agentSessionIngestInputSchema.safeParse({ ...base, projectId: "p" })
				.success,
		).toBe(false);
		expect(
			agentSessionIngestInputSchema.safeParse({
				...base,
				workspaceId: "w",
				projectId: "p",
			}).success,
		).toBe(true);
	});
});

describe("mapAgentSessionIngest", () => {
	const now = new Date("2026-12-04T03:00:00Z");
	const event = (requestId: string, timestamp: string) => ({
		requestId,
		timestamp,
		model: "m",
		inputTokens: 1,
		outputTokens: 2,
		cacheReadTokens: 3,
		cacheCreationTokens: 4,
	});

	it("spans the session over every reported time", () => {
		const { batch } = mapAgentSessionIngest(
			agentSessionIngestInputSchema.parse({
				agent: "claude_code",
				sessionId: "s1",
				startedAt: "2026-12-04T01:00:00Z",
				events: [
					event("r1", "2026-12-04T00:59:00Z"),
					event("r2", "2026-12-04T02:00:00Z"),
				],
			}),
			now,
		);
		expect(batch.startedAt).toEqual(new Date("2026-12-04T00:59:00Z"));
		expect(batch.endedAt).toEqual(new Date("2026-12-04T02:00:00Z"));
		expect(batch.events.map((e) => e.requestId)).toEqual(["r1", "r2"]);
	});

	it("starts a session that reports no time at now, with no end", () => {
		const { batch, facts } = mapAgentSessionIngest(
			agentSessionIngestInputSchema.parse({
				agent: "claude_code",
				sessionId: "s1",
				botName: " bot ",
				workspaceId: "w",
				repositoryUrl: "https://user:secret@github.com/acme/app.git",
			}),
			now,
		);
		expect(batch.startedAt).toEqual(now);
		expect(batch.endedAt).toBeNull();
		expect(batch.repositoryUrl).toBe("https://github.com/acme/app");
		expect(facts).toEqual({
			title: null,
			claimedBotName: "bot",
			branch: null,
			refs: null,
			explicitDestination: { workspaceId: "w", projectId: null },
		});
	});
});
