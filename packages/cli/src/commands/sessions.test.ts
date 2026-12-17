import { expect, it } from "vitest";

import { runCli } from "../cli";
import { saveSignin } from "../signin-credentials";
import {
	createTestContext,
	fakeApi,
	projectFixture,
	workspaceFixture,
} from "../test-helpers";

const acme = workspaceFixture("acme", "owner");
const apiProject = projectFixture("api", acme.id);

const agent = {
	id: "agt1",
	product: "claude_code",
	kind: "seat",
	name: null,
	ordinal: 2,
};

function session(over: Record<string, unknown>) {
	return {
		id: "s1",
		product: "claude_code",
		agent,
		botName: null,
		productSessionId: "x",
		userId: "u1",
		workspaceId: acme.id,
		projectId: apiProject.id,
		title: "Fix the build",
		repositoryUrl: null,
		branches: null,
		refs: null,
		usage: [
			{
				model: "claude-opus-4-8",
				inputTokens: 600,
				outputTokens: 300,
				cacheReadTokens: 0,
				cacheCreationTokens: 0,
			},
			{
				model: "claude-haiku-4-5",
				inputTokens: 100,
				outputTokens: 50,
				cacheReadTokens: 0,
				cacheCreationTokens: 0,
			},
		],
		agentTimeMs: 90 * 60_000,
		startedAt: "2026-06-12T09:00:00.000Z",
		endedAt: null,
		...over,
	};
}

function loggedIn(configDir: string): void {
	saveSignin(configDir, {
		baseUrl: "https://spantail.example.com",
		machineName: "test-machine",
		ingestToken: "spantail_uit_test",
		apiToken: "spantail_dat_test",
		defaultWorkspace: "acme",
	});
}

it("lists a workspace's sessions, unknowns shown as unknown", async () => {
	const stub = fakeApi([
		{ path: "/workspaces", body: [acme] },
		{ path: `/workspaces/${acme.id}/projects`, body: [apiProject] },
		{
			path: "/agent-sessions",
			body: [
				session({}),
				session({
					id: "s2",
					agent: null,
					product: "codex",
					botName: "nightly",
					usage: null,
					agentTimeMs: null,
				}),
			],
		},
	]);
	const { ctx, stdout, stderr, configDir } = createTestContext({
		fetch: stub.fetch,
	});
	loggedIn(configDir);

	expect(
		await runCli(
			[
				"sessions",
				"list",
				"--project",
				"api",
				"--product",
				"codex",
				"--bot",
				"nightly",
				"--from",
				"2026-06-01",
			],
			ctx,
		),
	).toBe(0);
	const query = stub.calls.find((call) =>
		call.url.pathname.endsWith("/agent-sessions"),
	)?.url.searchParams;
	expect(query?.get("workspaceId")).toBe(acme.id);
	expect(query?.get("projectId")).toBe(apiProject.id);
	expect(query?.get("product")).toBe("codex");
	expect(query?.get("botName")).toBe("nightly");
	expect(query?.get("from")).toBe("2026-06-01");
	expect(query?.get("limit")).toBe("20");

	const [header, first, second] = stdout.text().trimEnd().split("\n");
	expect(header).toMatch(/^STARTED\s+AGENT\s+BOT\s+PROJECT\s+TITLE/);
	expect(first).toContain("Claude Code 2");
	expect(first).toContain("1h 30m");
	expect(first).toContain("700/350");
	expect(second).toContain("nightly");
	expect(second).toMatch(/unknown\s+unknown\s+s2$/);
	expect(stderr.text()).toBe("2 sessions\n");
});

it("lists the caller's own sessions in Other", async () => {
	const stub = fakeApi([{ path: "/agent-sessions", body: [] }]);
	const { ctx, stderr, configDir } = createTestContext({ fetch: stub.fetch });
	loggedIn(configDir);

	expect(await runCli(["sessions", "list", "--other"], ctx)).toBe(0);
	const query = stub.calls.at(-1)?.url.searchParams;
	expect(query?.get("destination")).toBe("other");
	expect(query?.get("workspaceId")).toBeNull();
	expect(stderr.text()).toBe("No sessions found.\n");
});

it("rejects --other with a workspace or project", async () => {
	const { ctx, configDir } = createTestContext({ fetch: fakeApi([]).fetch });
	loggedIn(configDir);

	expect(
		await runCli(["sessions", "list", "--other", "--workspace", "acme"], ctx),
	).toBe(2);
	expect(
		await runCli(["sessions", "list", "--other", "--project", "api"], ctx),
	).toBe(2);
	expect(await runCli(["sessions", "list", "--product", "cursor"], ctx)).toBe(
		2,
	);
});

it("summarizes sessions grouped by the keys asked for, per agent", async () => {
	const stub = fakeApi([
		{
			path: "/agent-sessions/summary",
			body: {
				groups: [
					{
						key: { date: "2026-06-12" },
						sessionCount: 3,
						agentTimeMs: 30 * 60_000,
						unknownAgentTimeCount: 1,
						unknownTokensCount: 1,
						byAgent: [
							{
								agentId: "agt1",
								sessionCount: 2,
								agentTimeMs: 30 * 60_000,
								unknownAgentTimeCount: 0,
								unknownTokensCount: 0,
								tokens: {
									inputTokens: 700,
									outputTokens: 350,
									cacheReadTokens: 0,
									cacheCreationTokens: 0,
									totalTokens: 1050,
								},
							},
							{
								agentId: null,
								sessionCount: 1,
								agentTimeMs: null,
								unknownAgentTimeCount: 1,
								unknownTokensCount: 1,
								tokens: null,
							},
						],
					},
				],
				agents: [agent],
			},
		},
	]);
	const { ctx, stdout, configDir } = createTestContext({ fetch: stub.fetch });
	loggedIn(configDir);

	expect(
		await runCli(["sessions", "summary", "--mine", "--group-by", "date"], ctx),
	).toBe(0);
	const query = stub.calls.at(-1)?.url.searchParams;
	expect(query?.get("scope")).toBe("mine");
	expect(query?.get("groupBy")).toBe("date");
	const [header, first, second] = stdout.text().trimEnd().split("\n");
	expect(header).toMatch(/^DATE\s+AGENT\s+SESSIONS\s+AGENT TIME/);
	expect(first).toMatch(
		/^2026-06-12\s+Claude Code 2\s+2\s+30m\s+700\/350\s+0\s+0$/,
	);
	expect(second).toMatch(/\(no agent\)\s+1\s+unknown\s+unknown\s+1\s+1$/);
});

it("groups by up to four --group-by keys", async () => {
	const stub = fakeApi([
		{ path: "/agent-sessions/summary", body: { groups: [], agents: [] } },
	]);
	const { ctx, configDir } = createTestContext({ fetch: stub.fetch });
	loggedIn(configDir);

	const groupBy = "agent,date,user,bot";
	expect(
		await runCli(["sessions", "summary", "--mine", "--group-by", groupBy], ctx),
	).toBe(0);
	expect(stub.calls.at(-1)?.url.searchParams.get("groupBy")).toBe(groupBy);
});

it("rejects unknown, repeated, or more than four --group-by keys", async () => {
	const { ctx, configDir } = createTestContext({ fetch: fakeApi([]).fetch });
	loggedIn(configDir);

	for (const groupBy of ["team", "date,date", "agent,date,user,bot,project"]) {
		expect(
			await runCli(
				["sessions", "summary", "--mine", "--group-by", groupBy],
				ctx,
			),
		).toBe(2);
	}
	expect(await runCli(["sessions", "summary", "--mine", "--other"], ctx)).toBe(
		2,
	);
});

it("lists the caller's agents with their built names", async () => {
	const stub = fakeApi([
		{
			path: "/agents",
			body: [agent, { ...agent, id: "agt2", kind: "api_key", ordinal: null }],
		},
	]);
	const { ctx, stdout, configDir } = createTestContext({ fetch: stub.fetch });
	loggedIn(configDir);

	expect(await runCli(["agents", "list"], ctx)).toBe(0);
	const lines = stdout.text().trimEnd().split("\n");
	expect(lines[1]).toMatch(/^Claude Code 2\s+claude_code\s+seat\s+agt1$/);
	expect(lines[2]).toMatch(
		/^Claude Code - API\s+claude_code\s+api_key\s+agt2$/,
	);
});

it("lists a session's model calls, unknowns shown as unknown", async () => {
	const call = {
		requestId: "req_1",
		timestamp: "2026-06-12T09:00:00.000Z",
		model: "claude-opus-5-5",
		inputTokens: 600,
		outputTokens: 300,
		cacheReadTokens: 40,
		cacheCreationTokens: 5,
		reasoningOutputTokens: 0,
		effort: "high",
		serviceTier: "standard",
		speed: "fast",
		subagentId: "a1ad3e58",
		durationMs: 187,
		timeToFirstChunkMs: 129,
	};
	const stub = fakeApi([
		{
			path: "/agent-sessions/s1/calls",
			body: [
				call,
				{
					...call,
					requestId: null,
					reasoningOutputTokens: null,
					effort: null,
					serviceTier: null,
					speed: null,
					subagentId: null,
					durationMs: null,
					timeToFirstChunkMs: null,
				},
			],
		},
	]);
	const { ctx, stdout, stderr, configDir } = createTestContext({
		fetch: stub.fetch,
	});
	loggedIn(configDir);

	expect(
		await runCli(
			["sessions", "calls", "s1", "--limit", "2", "--offset", "4"],
			ctx,
		),
	).toBe(0);
	const query = stub.calls[0]?.url.searchParams;
	expect(query?.get("limit")).toBe("2");
	expect(query?.get("offset")).toBe("4");
	const [header, first, second] = stdout.text().trimEnd().split("\n");
	expect(header).toMatch(/^TIME\s+MODEL\s+TOKENS/);
	expect(first).toMatch(
		/600\/300\s+40\/5\s+0\s+high\s+standard\s+fast\s+187ms\s+129ms\s+a1ad3e58\s+req_1$/,
	);
	expect(second).toMatch(/40\/5(\s+unknown){7}$/);
	expect(stderr.text()).toBe("2 calls; more may follow with --offset 6\n");

	expect(await runCli(["sessions", "calls"], ctx)).toBe(2);
});
