import { expect, it } from "vitest";

import { runCli } from "../cli";
import { saveConfig } from "../config";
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
		externalSessionId: "x",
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
	saveConfig(configDir, {
		baseUrl: "https://spantail.example.com",
		token: "spantail_pat_test",
		defaultWorkspace: "acme",
	});
}

it("lists a workspace's sessions, unknowns shown as unknown", async () => {
	const stub = fakeApi([
		{ path: "/workspaces", body: [acme] },
		{ path: `/workspaces/${acme.id}/projects`, body: [apiProject] },
		{
			version: "v2",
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
	const stub = fakeApi([{ version: "v2", path: "/agent-sessions", body: [] }]);
	const { ctx, stderr, configDir } = createTestContext({ fetch: stub.fetch });
	loggedIn(configDir);

	expect(await runCli(["sessions", "list", "--other"], ctx)).toBe(0);
	const query = stub.calls.at(-1)?.url.searchParams;
	expect(query?.get("unclassified")).toBe("true");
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

it("lists the caller's agents with their built names", async () => {
	const stub = fakeApi([
		{
			version: "v2",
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
