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
	const base = { product: "claude_code", productSessionId: "s1" };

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
				product: "claude_code",
				productSessionId: "s1",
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
				product: "claude_code",
				productSessionId: "s1",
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

describe("Codex turns", () => {
	const now = new Date("2026-12-04T03:00:00Z");
	const turn = {
		startedAt: "2026-12-04T02:47:00.520Z",
		endedAt: "2026-12-04T02:47:06.433Z",
		durationMs: 5936,
	};

	it("accepts turns for Codex only, each ending after it starts", () => {
		const parse = (input: unknown) =>
			agentSessionIngestInputSchema.safeParse(input).success;
		expect(
			parse({ product: "codex", productSessionId: "c1", turns: [turn] }),
		).toBe(true);
		expect(
			parse({ product: "claude_code", productSessionId: "s1", turns: [turn] }),
		).toBe(false);
		expect(
			parse({
				product: "codex",
				productSessionId: "c1",
				turns: [{ ...turn, endedAt: "2026-12-04T02:46:00Z" }],
			}),
		).toBe(false);
	});

	it("reserves the OTel-derived request id prefix", () => {
		expect(
			agentSessionIngestInputSchema.safeParse({
				product: "codex",
				productSessionId: "c1",
				events: [
					{
						requestId: "otel:2026-12-04T02:47:04.297Z",
						timestamp: "2026-12-04T02:47:04.297Z",
						model: "m",
						inputTokens: 1,
						outputTokens: 1,
						cacheReadTokens: 0,
						cacheCreationTokens: 0,
					},
				],
			}).success,
		).toBe(false);
	});

	it("maps turns to agent-time samples keyed by their bounds", () => {
		const { batch } = mapAgentSessionIngest(
			agentSessionIngestInputSchema.parse({
				product: "codex",
				productSessionId: "c1",
				turns: [turn],
			}),
			now,
		);
		expect(batch.agentTime).toEqual([
			{
				startTimeUnixNano: "1796352420520000000",
				timeUnixNano: "1796352426433000000",
				durationMs: 5936,
			},
		]);
		expect(batch.startedAt).toEqual(new Date(turn.startedAt));
		expect(batch.endedAt).toEqual(new Date(turn.endedAt));
	});
});
