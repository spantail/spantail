import { env } from "cloudflare:workers";
import type {
	ProjectGithubItem,
	ProjectGithubItemDetail,
} from "@spantail/core";
import { createDb, schema, upsertGithubItem } from "@spantail/db";
import { expect, it } from "vitest";

import { apiGet, apiJson, signUpUser } from "../../../test/helpers";

async function userId(cookie: string): Promise<string> {
	const me = (await (await apiGet("/api/v2/me", cookie)).json()) as {
		user: { id: string };
	};
	return me.user.id;
}

// The workspace owner, a project member, and a workspace member outside the
// project.
async function setup() {
	const admin = await signUpUser("Admin", "admin@example.com");
	const member = await signUpUser("Member", "member@example.com");
	const outsider = await signUpUser("Outsider", "outsider@example.com");
	const ws = (await (
		await apiJson(
			"POST",
			"/api/v2/workspaces",
			{ slug: "acme", name: "Acme" },
			admin,
		)
	).json()) as { id: string };
	for (const email of ["member@example.com", "outsider@example.com"]) {
		await apiJson(
			"POST",
			`/api/v2/workspaces/${ws.id}/members`,
			{ email },
			admin,
		);
	}
	const project = (await (
		await apiJson(
			"POST",
			`/api/v2/workspaces/${ws.id}/projects`,
			{ slug: "app", name: "App" },
			admin,
		)
	).json()) as { id: string };
	const ids = {
		admin: await userId(admin),
		member: await userId(member),
	};
	await apiJson(
		"POST",
		`/api/v2/projects/${project.id}/members`,
		{ userId: ids.member },
		admin,
	);
	const db = createDb(env.DB);
	await db.insert(schema.aiAgents).values([
		{
			id: "a-seat",
			userId: ids.member,
			product: "claude_code",
			accountKey: "seat:1",
		},
		{
			id: "a-codex",
			userId: ids.member,
			product: "codex",
			accountKey: "api_key",
		},
	]);
	return { admin, member, outsider, ws, project, ids, db };
}

const usage = (input: number, output: number) => [
	{
		model: "claude-opus-5-5",
		inputTokens: input,
		outputTokens: output,
		cacheReadTokens: 0,
		cacheCreationTokens: 0,
	},
];

async function seed() {
	const ctx = await setup();
	const { db, ws, project, ids, member, admin } = ctx;
	// The member's entries on #1 (in the period and before it) and on #2.
	for (const [date, minutes, refs] of [
		["2026-12-03", 60, [{ repo: "acme/app", number: 1 }]],
		["2026-11-01", 30, [{ repo: "acme/app", number: 1 }]],
		["2026-12-04", 45, [{ repo: "Acme/App", number: 2 }]],
	] as const) {
		const res = await apiJson(
			"POST",
			"/api/v2/work-entries",
			{
				workspaceId: ws.id,
				projectId: project.id,
				entryDate: date,
				durationMinutes: minutes,
				description: `Work on ${refs[0]?.number}`,
				githubRefs: refs,
			},
			member,
		);
		expect(res.status).toBe(201);
	}
	// The admin's entry on #1: counts in #1's total.
	await apiJson(
		"POST",
		"/api/v2/work-entries",
		{
			workspaceId: ws.id,
			projectId: project.id,
			entryDate: "2026-12-05",
			durationMinutes: 15,
			description: "Review",
			githubRefs: [{ repo: "acme/app", number: 1 }],
		},
		admin,
	);
	// Two agents on #1 (one by a bot, one of unknown usage), one on #3 only.
	await db.insert(schema.agentSessions).values([
		{
			id: "s-seat",
			userId: ids.member,
			product: "claude_code",
			agentId: "a-seat",
			productSessionId: "s-seat",
			workspaceId: ws.id,
			projectId: project.id,
			refs: ["github:acme/app#1"],
			usage: usage(100, 20),
			startedAt: new Date("2026-12-03T10:00:00Z"),
		},
		{
			id: "s-seat-2",
			userId: ids.member,
			product: "claude_code",
			agentId: "a-seat",
			productSessionId: "s-seat-2",
			workspaceId: ws.id,
			projectId: project.id,
			refs: ["github:acme/app#1"],
			usage: usage(10, 2),
			claimedBotName: "nightly-bot",
			startedAt: new Date("2026-12-06T10:00:00Z"),
		},
		{
			id: "s-codex",
			userId: ids.member,
			product: "codex",
			agentId: "a-codex",
			productSessionId: "s-codex",
			workspaceId: ws.id,
			projectId: project.id,
			refs: ["github:acme/app#1", "github:acme/app#3"],
			startedAt: new Date("2026-12-02T10:00:00Z"),
		},
	]);
	return ctx;
}

async function list(
	cookie: string,
	projectId: string,
	query = "from=2026-12-01&to=2026-12-31",
): Promise<ProjectGithubItem[]> {
	const res = await apiGet(
		`/api/v2/projects/${projectId}/github-items?${query}`,
		cookie,
	);
	expect(res.status).toBe(200);
	return (await res.json()) as ProjectGithubItem[];
}

it("lists the period's issues and pull requests with their whole totals", async () => {
	const { admin, project } = await seed();
	const items = await list(admin, project.id);
	expect(items.map((x) => [x.repo, x.number, x.lastActivityDate])).toEqual([
		["acme/app", 1, "2026-12-06"],
		["acme/app", 2, "2026-12-04"],
		["acme/app", 3, "2026-12-02"],
	]);
	const [first, second, third] = items;
	// Every entry on #1, whatever its date or author.
	expect(first?.workMinutes).toBe(105);
	// Tokens per agent, never added up across agents; the session of unknown
	// usage (Codex's) is counted, not added as 0.
	expect(
		first?.tokensByAgent.map((a) => [
			a.agentId,
			a.tokens.inputTokens,
			a.tokens.outputTokens,
		]),
	).toEqual([["a-seat", 110, 22]]);
	expect(first?.unknownSessions).toBe(1);
	expect([second?.tokensByAgent, second?.unknownSessions]).toEqual([[], 0]);
	expect(third?.workMinutes).toBeNull();
	// Only unknown usage: unknown, not 0.
	expect([third?.tokensByAgent, third?.unknownSessions]).toEqual([[], 1]);
	// Without the App, GitHub's facts are unknown.
	expect(first?.item).toBeNull();
});

it("lists by the period and the filter, totals stay whole", async () => {
	const { admin, project, ids } = await seed();
	const november = await list(
		admin,
		project.id,
		"from=2026-11-01&to=2026-11-30",
	);
	expect(november.map((x) => x.number)).toEqual([1]);
	expect(november[0]?.workMinutes).toBe(105);
	const bot = await list(
		admin,
		project.id,
		`from=2026-12-01&to=2026-12-31&userId=${ids.member}&botName=nightly-bot`,
	);
	expect(bot.map((x) => x.number)).toEqual([1]);
	const adminOnly = await list(
		admin,
		project.id,
		`from=2026-12-01&to=2026-12-31&userId=${ids.admin}`,
	);
	expect(adminOnly.map((x) => x.number)).toEqual([1]);
});

// The workspace's mapping of a repository to the project.
const mapRepo = (
	db: ReturnType<typeof createDb>,
	repo: string,
	ws: { id: string },
	project: { id: string },
) =>
	db.insert(schema.githubRepoMappings).values({
		id: `m-${repo}`,
		repoFullName: repo,
		projectId: project.id,
		workspaceId: ws.id,
		source: "manual",
	});

it("shows GitHub's facts when known", async () => {
	const { admin, project, db, ws } = await seed();
	await mapRepo(db, "acme/app", ws, project);
	await upsertGithubItem(db, {
		repoFullName: "Acme/App",
		number: 2,
		kind: "pull_request",
		title: "Add pagination",
		state: "merged",
	});
	const items = await list(admin, project.id);
	expect(items.find((x) => x.number === 2)?.item).toEqual({
		kind: "pull_request",
		title: "Add pagination",
		state: "merged",
	});
});

it("counts only what the caller may read", async () => {
	const { outsider, project } = await seed();
	// Outside the project: none of its entries or sessions are readable.
	expect(await list(outsider, project.id)).toEqual([]);
});

it("returns one issue's entries and sessions, any date", async () => {
	const { admin, project } = await seed();
	const res = await apiGet(
		`/api/v2/projects/${project.id}/github-items/acme/app/1`,
		admin,
	);
	expect(res.status).toBe(200);
	const detail = (await res.json()) as ProjectGithubItemDetail;
	expect(detail.workEntries.map((e) => e.entryDate)).toEqual([
		"2026-12-05",
		"2026-12-03",
		"2026-11-01",
	]);
	expect(detail.agentSessions.map((s) => s.id).sort()).toEqual([
		"s-codex",
		"s-seat",
		"s-seat-2",
	]);
});

it("hides an item the caller can read nothing on", async () => {
	const { outsider, admin, project, db } = await seed();
	await upsertGithubItem(db, {
		repoFullName: "acme/app",
		number: 1,
		kind: "issue",
		title: "Private plans",
		state: "open",
	});
	// The outsider reads none of the project's activity on #1.
	expect(
		(
			await apiGet(
				`/api/v2/projects/${project.id}/github-items/acme/app/1`,
				outsider,
			)
		).status,
	).toBe(404);
	// Nor anything on an item the project never pointed at.
	expect(
		(
			await apiGet(
				`/api/v2/projects/${project.id}/github-items/other/secret/9`,
				admin,
			)
		).status,
	).toBe(404);
});

it("counts a session once on an item its refs name twice", async () => {
	const { admin, project, ws, ids, db } = await setup();
	await db.insert(schema.agentSessions).values({
		id: "s-twice",
		userId: ids.member,
		product: "claude_code",
		agentId: "a-seat",
		productSessionId: "s-twice",
		workspaceId: ws.id,
		projectId: project.id,
		refs: ["github:Acme/App#1", "github:acme/app#1"],
		usage: usage(5, 1),
		startedAt: new Date("2026-12-03T10:00:00Z"),
	});
	const [item] = await list(admin, project.id);
	expect(item?.tokensByAgent[0]?.tokens.inputTokens).toBe(5);
});

it("answers 404 for a project outside the caller's workspaces", async () => {
	const { project } = await seed();
	const stranger = await signUpUser("Stranger", "stranger@example.com");
	const res = await apiGet(
		`/api/v2/projects/${project.id}/github-items?from=2026-12-01&to=2026-12-31`,
		stranger,
	);
	expect([403, 404]).toContain(res.status);
});

it("tells nothing of a repository the workspace has not mapped", async () => {
	const { admin, member, project, db, ws } = await seed();
	// Another workspace's private repository, its facts in the cache.
	const other = (await (
		await apiJson(
			"POST",
			"/api/v2/workspaces",
			{ slug: "other", name: "Other" },
			admin,
		)
	).json()) as { id: string };
	const otherProject = (await (
		await apiJson(
			"POST",
			`/api/v2/workspaces/${other.id}/projects`,
			{ slug: "secret", name: "Secret" },
			admin,
		)
	).json()) as { id: string };
	await mapRepo(db, "other/private", other, otherProject);
	await upsertGithubItem(db, {
		repoFullName: "other/private",
		number: 1,
		kind: "issue",
		title: "Private plans",
		state: "open",
	});
	// A reference anyone may put on their own entry grants nothing.
	await apiJson(
		"POST",
		"/api/v2/work-entries",
		{
			workspaceId: ws.id,
			projectId: project.id,
			entryDate: "2026-12-04",
			durationMinutes: 15,
			description: "Probe",
			githubRefs: [{ repo: "other/private", number: 1 }],
		},
		member,
	);
	const items = await list(member, project.id);
	expect(items.find((x) => x.repo === "other/private")?.item).toBeNull();
	const res = await apiGet(
		`/api/v2/projects/${project.id}/github-items/other/private/1`,
		member,
	);
	expect(res.status).toBe(200);
	expect(((await res.json()) as ProjectGithubItemDetail).item).toBeNull();
});

it("gives the panels GitHub's facts on mapped repositories only", async () => {
	const { member, project, db, ws } = await seed();
	await upsertGithubItem(db, {
		repoFullName: "acme/app",
		number: 1,
		kind: "issue",
		title: "Login redirect",
		state: "open",
	});
	const facts = { kind: "issue", title: "Login redirect", state: "open" };
	const entryRefs = async () => {
		const entries = (await (
			await apiGet(
				`/api/v2/work-entries?workspaceId=${ws.id}&projectId=${project.id}&from=2026-12-03&to=2026-12-03`,
				member,
			)
		).json()) as { id: string }[];
		return (await (
			await apiGet(
				`/api/v2/work-entries/${entries[0]?.id}/github-items`,
				member,
			)
		).json()) as { number: number; item: unknown }[];
	};
	const sessionItems = async () =>
		(await (
			await apiGet("/api/v2/agent-sessions/s-codex/github-items", member)
		).json()) as { number: number; item: unknown }[];
	// Not mapped to the workspace yet: named by number only.
	expect((await entryRefs())[0]?.item).toBeNull();
	expect((await sessionItems()).map((x) => x.item)).toEqual([null, null]);
	await mapRepo(db, "acme/app", ws, project);
	expect((await entryRefs())[0]?.item).toEqual(facts);
	expect((await sessionItems()).map((x) => [x.number, x.item])).toEqual([
		[1, facts],
		[3, null],
	]);
});

async function listWorkspace(
	cookie: string,
	workspaceId: string,
	query = "from=2026-12-01&to=2026-12-31",
): Promise<ProjectGithubItem[]> {
	const res = await apiGet(
		`/api/v2/workspaces/${workspaceId}/github-items?${query}`,
		cookie,
	);
	expect(res.status).toBe(200);
	return (await res.json()) as ProjectGithubItem[];
}

it("lists a workspace's issues and pull requests, totals over the scope", async () => {
	const { admin, member, ws, project, ids } = await seed();
	// Every project: whole totals across members.
	const all = await listWorkspace(admin, ws.id);
	expect(all.map((x) => [x.number, x.workMinutes])).toEqual([
		[1, 105],
		[2, 45],
		[3, null],
	]);
	// One member: only their work and sessions, in the list and the totals.
	const mine = await listWorkspace(
		member,
		ws.id,
		`from=2026-12-01&to=2026-12-31&userId=${ids.member}`,
	);
	expect(mine.map((x) => [x.number, x.workMinutes])).toEqual([
		[1, 90],
		[2, 45],
		[3, null],
	]);
	const adminOnly = await listWorkspace(
		admin,
		ws.id,
		`from=2026-12-01&to=2026-12-31&userId=${ids.admin}`,
	);
	expect(
		adminOnly.map((x) => [x.number, x.workMinutes, x.tokensByAgent]),
	).toEqual([[1, 15, []]]);
	// One project: the same as that project's items here.
	const inProject = await listWorkspace(
		admin,
		ws.id,
		`from=2026-12-01&to=2026-12-31&projectId=${project.id}`,
	);
	expect(inProject.map((x) => x.number)).toEqual([1, 2, 3]);
	const elsewhere = await listWorkspace(
		admin,
		ws.id,
		"from=2026-12-01&to=2026-12-31&projectId=nope",
	);
	expect(elsewhere).toEqual([]);
});

it("refuses a workspace's list to a non-member", async () => {
	const { ws } = await seed();
	const stranger = await signUpUser("Stranger", "stranger@example.com");
	const res = await apiGet(
		`/api/v2/workspaces/${ws.id}/github-items?from=2026-12-01&to=2026-12-31`,
		stranger,
	);
	expect(res.status).toBe(404);
});

it("returns one issue in a workspace, narrowed to a member and a project", async () => {
	const { admin, member, ws, project, ids } = await seed();
	const detail = async (cookie: string, query: string) => {
		const res = await apiGet(
			`/api/v2/workspaces/${ws.id}/github-items/acme/app/1?${query}`,
			cookie,
		);
		expect(res.status).toBe(200);
		return (await res.json()) as ProjectGithubItemDetail;
	};
	// Everyone's, any date.
	const all = await detail(admin, "");
	expect(all.workEntries.map((e) => e.entryDate)).toEqual([
		"2026-12-05",
		"2026-12-03",
		"2026-11-01",
	]);
	expect(all.agentSessions).toHaveLength(3);
	// One member's own: only their entries and sessions.
	const mine = await detail(
		member,
		`userId=${ids.member}&projectId=${project.id}`,
	);
	expect(mine.workEntries.map((e) => e.userId)).toEqual([
		ids.member,
		ids.member,
	]);
	expect(mine.agentSessions.map((s) => s.id).sort()).toEqual([
		"s-codex",
		"s-seat",
		"s-seat-2",
	]);
	const adminOnly = await detail(admin, `userId=${ids.admin}`);
	expect(adminOnly.workEntries.map((e) => e.durationMinutes)).toEqual([15]);
	expect(adminOnly.agentSessions).toEqual([]);
	// Nothing on it in the scope: not found.
	expect(
		(
			await apiGet(
				`/api/v2/workspaces/${ws.id}/github-items/acme/app/1?projectId=nope`,
				admin,
			)
		).status,
	).toBe(404);
	expect(
		(
			await apiGet(
				`/api/v2/workspaces/${ws.id}/github-items/acme/app/2?userId=${ids.admin}`,
				admin,
			)
		).status,
	).toBe(404);
});

it("refuses a workspace's issue to a non-member", async () => {
	const { ws } = await seed();
	const stranger = await signUpUser("Stranger", "stranger@example.com");
	const res = await apiGet(
		`/api/v2/workspaces/${ws.id}/github-items/acme/app/1`,
		stranger,
	);
	expect(res.status).toBe(404);
});

it("removes only the caller's own links to an issue, across the workspace", async () => {
	const { admin, member, ws, ids, db } = await seed();
	await upsertGithubItem(db, {
		repoFullName: "acme/app",
		number: 1,
		kind: "issue",
		title: "Fix login",
		state: "open",
	});
	// A reference spelled in another case names the same issue; the admin's
	// session on #1, outside any project, stays.
	await env.DB.prepare("update agent_sessions set refs = ? where id = ?")
		.bind(
			JSON.stringify(["github:Acme/App#1", "github:acme/app#4"]),
			"s-seat-2",
		)
		.run();
	await db.insert(schema.agentSessions).values({
		id: "s-admin",
		userId: ids.admin,
		product: "claude_code",
		productSessionId: "s-admin",
		workspaceId: ws.id,
		refs: ["github:acme/app#1"],
		startedAt: new Date("2026-12-07T10:00:00Z"),
	});

	const res = await apiJson(
		"POST",
		`/api/v2/workspaces/${ws.id}/github-items/Acme/App/1/unlink`,
		{},
		member,
	);
	expect(res.status).toBe(200);
	expect(await res.json()).toEqual({ workEntries: 2, agentSessions: 3 });

	// The member's links are gone; the admin's entry link stays.
	const links = await env.DB.prepare(
		`select e.user_id as author from work_entry_github_links l
			join work_entries e on e.id = l.work_entry_id where l.number = 1`,
	).all();
	expect(links.results).toEqual([{ author: ids.admin }]);
	// The member's sessions keep their other references; the admin's is untouched.
	const refs = Object.fromEntries(
		(
			await db
				.select({
					id: schema.agentSessions.id,
					refs: schema.agentSessions.refs,
				})
				.from(schema.agentSessions)
		).map((row) => [row.id, row.refs]),
	);
	expect(refs).toEqual({
		"s-seat": null,
		"s-seat-2": ["github:acme/app#4"],
		"s-codex": ["github:acme/app#3"],
		"s-admin": ["github:acme/app#1"],
	});
	// The entries themselves and GitHub's facts stay.
	expect(await db.$count(schema.workEntries, undefined)).toBe(4);
	expect(await db.$count(schema.githubItems, undefined)).toBe(1);
	// Gone from the member's own list (Home), still on the admin's.
	const mine = await listWorkspace(
		member,
		ws.id,
		`from=2026-11-01&to=2026-12-31&userId=${ids.member}`,
	);
	expect(mine.map((x) => x.number)).toEqual([4, 2, 3]);
	const everyone = await listWorkspace(admin, ws.id);
	expect(everyone.find((x) => x.number === 1)?.workMinutes).toBe(15);
});

it("unlinks nothing when the caller has no link to the issue", async () => {
	const { admin, outsider, ws, db } = await seed();
	const before = await db.select().from(schema.workEntryGithubLinks);
	const res = await apiJson(
		"POST",
		`/api/v2/workspaces/${ws.id}/github-items/acme/app/1/unlink`,
		{},
		outsider,
	);
	expect(res.status).toBe(200);
	expect(await res.json()).toEqual({ workEntries: 0, agentSessions: 0 });
	expect(await db.select().from(schema.workEntryGithubLinks)).toEqual(before);
	expect(
		(await listWorkspace(admin, ws.id)).find((x) => x.number === 1)
			?.workMinutes,
	).toBe(105);
	// Not a member: not found.
	const stranger = await signUpUser("Stranger", "stranger@example.com");
	expect(
		(
			await apiJson(
				"POST",
				`/api/v2/workspaces/${ws.id}/github-items/acme/app/1/unlink`,
				{},
				stranger,
			)
		).status,
	).toBe(404);
});
