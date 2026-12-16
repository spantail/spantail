import { fileURLToPath, URL } from "node:url";
import { splitFrontMatter } from "@spantail/core";
import { describe, expect, it } from "vitest";

import { compareReportEntries, generateDataset } from "./generate";
import { loadConfig } from "./schema";
import { datasetToSql } from "./to-sql";

type Row = Record<string, unknown>;
type Filters = {
	workspaceIds: string[];
	dateRange: { from: string; to: string };
};

const dataDir = (name: string) =>
	fileURLToPath(new URL(`../../../examples/${name}/db/seed/`, import.meta.url));

// A Thursday evening in mid-June: the activity window covers all of May, so May
// is the one completed month and weekday entries land throughout.
const NOW = new Date("2026-06-18T09:00:00Z");

// Tests exercise the generator against the shipped English `demo` dataset
// unless they ask for the other one. Datasets are reused between tests, since
// hashing the passwords takes most of a run.
const built = new Map<string, ReturnType<typeof generateDataset>>();
async function build(name: "demo" | "demo-ja" = "demo", now = NOW) {
	const key = `${name}:${now.toISOString()}`;
	const pending =
		built.get(key) ??
		generateDataset(now, dataDir(name), name === "demo" ? "en" : "ja", name);
	built.set(key, pending);
	const dataset = await pending;
	const rows = (table: string): Row[] =>
		dataset.tables.find((t) => t.table === table)?.rows ?? [];
	return { dataset, rows };
}

describe("generateDataset", () => {
	it("creates the expected world", async () => {
		const { dataset, rows } = await build();
		expect(rows("user")).toHaveLength(6);
		expect(rows("account")).toHaveLength(6);
		expect(rows("workspaces")).toHaveLength(5);
		// 5 internal + Acme 3 + Globex 3 + Meridian 2 + Initech 1.
		expect(rows("workspaceMembers")).toHaveLength(14);
		// 14 with work, plus Northwind's Research with none (a blank project).
		expect(rows("projects")).toHaveLength(15);
		// Three starter templates (Daily/Weekly/Monthly), in the dataset's locale.
		expect(rows("reportTemplates")).toHaveLength(3);
		expect(rows("instanceSettings")).toHaveLength(1);
		expect(dataset.credentials).toHaveLength(6);
	});

	it("seeds project members who are all workspace members", async () => {
		const { rows } = await build();
		const projectMembers = rows("projectMembers");
		expect(projectMembers.length).toBeGreaterThan(0);
		const projectWorkspace = new Map(
			rows("projects").map((p) => [p.id as string, p.workspaceId as string]),
		);
		const wsMembership = new Set(
			rows("workspaceMembers").map(
				(m) => `${m.workspaceId as string}:${m.userId as string}`,
			),
		);
		for (const pm of projectMembers) {
			const ws = projectWorkspace.get(pm.projectId as string);
			expect(wsMembership.has(`${ws}:${pm.userId as string}`)).toBe(true);
		}
	});

	it("flags exactly one instance admin and one template author", async () => {
		const { rows } = await build();
		const users = rows("user");
		expect(users.filter((u) => u.isAdmin === true)).toHaveLength(1);
		expect(users.filter((u) => u.canManageTemplates === true)).toHaveLength(1);
	});

	it("logs varied hours on weekdays only, in quarter-hour units", async () => {
		const { rows } = await build();
		const entries = rows("workEntries");
		expect(entries.length).toBeGreaterThan(0);

		const perUserDay = new Map<string, number>();
		for (const e of entries) {
			const date = e.entryDate as string;
			const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
			expect(dow).toBeGreaterThanOrEqual(1);
			expect(dow).toBeLessThanOrEqual(5);
			const minutes = e.durationMinutes as number;
			expect(minutes).toBeGreaterThan(0);
			expect(minutes % 15).toBe(0);
			const key = `${e.userId}:${date}`;
			perUserDay.set(key, (perUserDay.get(key) ?? 0) + minutes);
		}
		const totals = [...perUserDay.values()];
		// Days should have texture, not a flat 8h — totals vary across the window.
		expect(new Set(totals).size).toBeGreaterThan(1);
		// ...but stay in a believable band around a typical ~8h day, and average
		// near it, so cadence/jitter can't silently drift totals far off.
		for (const total of totals) {
			expect(total).toBeGreaterThanOrEqual(150); // > ~2.5h
			expect(total).toBeLessThanOrEqual(840); // < ~14h
		}
		const avg = totals.reduce((a, b) => a + b, 0) / totals.length;
		expect(avg).toBeGreaterThan(420); // ~7h
		expect(avg).toBeLessThan(540); // ~9h
	});

	it("splits a day's work into entries that fit each person's role", async () => {
		const { rows } = await build();
		const names = new Map(rows("user").map((u) => [u.id, u.name as string]));
		const perDay = new Map<string, Map<string, number>>();
		for (const e of rows("workEntries")) {
			const name = names.get(e.userId) as string;
			const days = perDay.get(name) ?? new Map<string, number>();
			days.set(
				e.entryDate as string,
				(days.get(e.entryDate as string) ?? 0) + 1,
			);
			perDay.set(name, days);
		}
		const average = (name: string) => {
			const counts = [...(perDay.get(name)?.values() ?? [])];
			return counts.reduce((a, b) => a + b, 0) / counts.length;
		};
		expect(average("Alice Nakamura")).toBeGreaterThanOrEqual(4);
		expect(average("Frank Olsen")).toBeLessThan(2);
		// Research has no entries: a project screen's blank state.
		const research = rows("projects").find((p) => p.slug === "research");
		expect(rows("workEntries").some((e) => e.projectId === research?.id)).toBe(
			false,
		);
	});

	it("links each project's repository and its issues and pull requests", async () => {
		const { rows } = await build();
		const mappings = rows("githubRepoMappings");
		const initech = rows("workspaces").find((w) => w.slug === "initech");
		// Every project with work has a repository, except Initech's two.
		expect(mappings).toHaveLength(12);
		expect(mappings.some((m) => m.workspaceId === initech?.id)).toBe(false);
		const items = rows("githubItems");
		const kinds = new Set(items.map((i) => i.kind));
		expect(kinds).toEqual(new Set(["issue", "pull_request"]));
		const states = new Set(items.map((i) => i.state));
		expect(states).toEqual(new Set(["open", "closed", "merged"]));
		for (const repo of new Set(items.map((i) => i.repoFullName))) {
			const inRepo = items.filter((i) => i.repoFullName === repo);
			// Work in progress is open; what was finished is not.
			expect(inRepo.some((i) => i.state === "open")).toBe(true);
			expect(inRepo.some((i) => i.state !== "open")).toBe(true);
		}
		// Work entries and sessions name only items that exist.
		const itemKeys = new Set(
			items.map((i) => `${i.repoFullName as string}#${i.number as number}`),
		);
		const links = rows("workEntryGithubLinks");
		expect(links.length).toBeGreaterThan(0);
		for (const link of links) {
			expect(
				itemKeys.has(`${link.repoFullName as string}#${link.number as number}`),
			).toBe(true);
		}
		for (const session of rows("agentSessions")) {
			for (const ref of (session.refs as string[] | null) ?? []) {
				expect(itemKeys.has(ref.replace(/^github:/, ""))).toBe(true);
			}
		}
	});

	it("seeds devices, agents and bots as a team would run them", async () => {
		const { rows } = await build();
		const names = new Map(rows("user").map((u) => [u.id, u.name as string]));
		const sessions = rows("agentSessions");
		const sessionsOf = (agentId: unknown) =>
			sessions.filter((s) => s.agentId === agentId);
		const agentsOf = (name: string) =>
			rows("aiAgents").filter((a) => names.get(a.userId) === name);
		// Carol's seat and Daichi's Codex hold exactly 51 and 50 sessions: one
		// page and one more.
		const [carolSeat] = agentsOf("Carol Mendoza");
		const [daichiCodex] = agentsOf("Daichi Sato");
		expect(sessionsOf(carolSeat?.id)).toHaveLength(51);
		expect(sessionsOf(daichiCodex?.id)).toHaveLength(50);
		// Alice's second seat is renamed; Bilal's keeps its default name.
		expect(agentsOf("Alice Nakamura").map((a) => a.name)).toContain(
			"Claude Code (Meridian)",
		);
		expect(
			agentsOf("Bilal Rahman").filter(
				(a) =>
					String(a.accountKey).startsWith("seat:") &&
					a.product === "claude_code",
			),
		).toHaveLength(2);
		// Erin and Frank run no agents and have no devices.
		expect(agentsOf("Erin Walsh")).toHaveLength(0);
		expect(agentsOf("Frank Olsen")).toHaveLength(0);
		// Every session arrived from one of its user's devices, and an
		// environment token's carry no title, branch or bot.
		const tokens = new Map(rows("userIngestTokens").map((t) => [t.id, t]));
		for (const session of sessions) {
			const token = tokens.get(session.ingestTokenId);
			expect(token?.userId).toBe(session.userId);
			if (token?.kind === "environment") {
				expect(session.title).toBeNull();
				expect(session.claimedBotName).toBeNull();
			}
		}
		// Bots name their destination: Alice's one per workspace, Bilal's by
		// role across their workspaces.
		const bots = sessions.filter((s) => s.claimedBotName !== null);
		const botsOf = (name: string) =>
			new Set(
				bots
					.filter((s) => names.get(s.userId) === name)
					.map((s) => s.claimedBotName),
			);
		expect(botsOf("Alice Nakamura")).toEqual(
			new Set(["northwind-bot", "meridian-bot"]),
		);
		expect(botsOf("Bilal Rahman")).toEqual(
			new Set(["docs-bot", "triage-bot", "review-bot"]),
		);
		for (const s of bots) expect(s.destinationSource).toBe("explicit");
		const workspaceOf = (bot: string) =>
			new Set(
				bots.filter((s) => s.claimedBotName === bot).map((s) => s.workspaceId),
			);
		for (const [bot, slug] of [
			["northwind-bot", "northwind"],
			["meridian-bot", "meridian"],
		]) {
			const ws = rows("workspaces").find((w) => w.slug === slug);
			expect(workspaceOf(bot as string)).toEqual(new Set([ws?.id]));
		}
	});

	it("works in each member's own timezone", async () => {
		// Tokyo is already Jul 1, so June is complete there; in New York, where
		// Frank is, it is still the evening of Jun 30.
		const { rows } = await build("demo", new Date("2026-07-01T00:00:00Z"));
		const frank = rows("user").find((u) => u.name === "Frank Olsen");
		expect(frank?.timezone).toBe("America/New_York");
		const lastDayOf = (mine: boolean) =>
			rows("workEntries")
				.filter((e) => (e.userId === frank?.id) === mine)
				.map((e) => e.entryDate as string)
				.sort()
				.at(-1);
		expect(lastDayOf(true)).toBe("2026-06-30");
		expect(lastDayOf(false)).toBe("2026-07-01");
		const june = rows("reports").filter((r) => {
			const { from, to } = (r.filters as Filters).dateRange;
			return from === "2026-06-01" && to === "2026-06-30";
		});
		expect(june.length).toBeGreaterThan(0);
		expect(june.some((r) => r.ownerUserId === frank?.id)).toBe(false);
	});

	// A Monday morning before anyone worked, a Monday evening, a Friday night, a
	// weekend and the first day of a month.
	it.each([
		"2026-06-14T23:30:00Z",
		"2026-06-15T10:30:00Z",
		"2026-06-19T14:00:00Z",
		"2026-06-21T03:00:00Z",
		"2026-07-01T02:00:00Z",
	])("looks complete and never ahead of the clock at %s", async (at) => {
		const now = new Date(at);
		const { rows } = await build("demo", now);
		for (const [table, columns] of Object.entries({
			workEntries: ["createdAt", "endedAt"],
			agentSessions: ["startedAt", "endedAt"],
			reports: ["createdAt"],
			reportDeliveries: ["createdAt", "readAt"],
			reportComments: ["createdAt"],
			reportReactions: ["createdAt"],
			githubItems: ["itemUpdatedAt", "closedAt", "updatedAt"],
			userIngestTokens: ["lastUsedAt"],
		}))
			for (const row of rows(table))
				for (const column of columns) {
					const value = row[column] as Date | null | undefined;
					if (value) expect(value.getTime()).toBeLessThanOrEqual(now.getTime());
				}
		const idOf = (name: string) =>
			rows("user").find((u) => u.name === name)?.id;
		const alice = idOf("Alice Nakamura");
		const inbox = rows("reportDeliveries").filter(
			(d) => d.recipientUserId === alice,
		);
		expect(inbox.length).toBeGreaterThan(50);
		expect(inbox.some((d) => d.readAt === null)).toBe(true);
		expect(inbox.some((d) => d.readAt !== null)).toBe(true);
		// The last two weekdays are nobody's days off.
		for (const name of ["Alice Nakamura", "Bilal Rahman"]) {
			const dates = new Set(
				rows("workEntries")
					.filter((e) => e.userId === idOf(name))
					.map((e) => e.entryDate as string),
			);
			const today = new Date(now.getTime() + 9 * 3_600_000);
			const weekdays = [0, 1, 2, 3, 4]
				.map((back) => new Date(today.getTime() - back * 86_400_000))
				.filter((d) => d.getUTCDay() % 6 !== 0)
				.map((d) => d.toISOString().slice(0, 10));
			for (const date of weekdays.slice(0, 2)) expect(dates).toContain(date);
		}
		for (const [name, count] of [
			["Carol Mendoza", 51],
			["Daichi Sato", 50],
		] as const)
			expect(
				rows("agentSessions").filter((s) => s.userId === idOf(name)),
			).toHaveLength(count);
	});

	it.each(["demo", "demo-ja"] as const)(
		"tells one story per task in %s",
		async (name) => {
			const config = loadConfig(dataDir(name));
			const { rows } = await build(name);
			const projectKeys = new Map(
				rows("projects").map((p, i) => [p.id, config.projects[i]?.key ?? ""]),
			);
			const userKeys = new Map(
				rows("user").map((u, i) => [u.id, config.users[i]?.key ?? ""]),
			);
			const routine = new Set(
				Object.values(config.workPatterns.allocations)
					.flat()
					.flatMap((line) => Object.values(line.routine ?? {}).flat())
					.map(({ did }) => did),
			);
			// Nobody logs the same work twice, apart from their weekly routine.
			const seen = new Set<string>();
			for (const e of rows("workEntries")) {
				if (routine.has(e.description as string)) continue;
				const key = `${e.userId}:${e.projectId}:${e.description}`;
				expect(seen).not.toContain(key);
				seen.add(key);
			}
			// An entry and the issues and pull requests it names are one task's.
			const items = new Map(
				rows("githubItems").map((i) => [`${i.repoFullName}#${i.number}`, i]),
			);
			const entries = new Map(rows("workEntries").map((e) => [e.id, e]));
			for (const link of rows("workEntryGithubLinks")) {
				const entry = entries.get(link.workEntryId);
				const item = items.get(`${link.repoFullName}#${link.number}`);
				const task = config.tasks[
					projectKeys.get(entry?.projectId) ?? ""
				]?.find(
					(t) =>
						t.issue === item?.title || t.pulls.includes(item?.title as string),
				);
				expect(task?.by).toBe(userKeys.get(entry?.userId));
				const did = entry?.description as string;
				expect(
					task?.work.some((w) => w.did === did) ||
						did.toLowerCase().includes(task?.topic.toLowerCase() ?? "?"),
					did,
				).toBe(true);
			}
		},
	);

	it("gives both datasets the same tasks, bots and apps", () => {
		const shapeOf = (name: string) => {
			const { tasks, workPatterns, instance } = loadConfig(dataDir(name));
			return {
				tasks: Object.entries(tasks).map(([project, list]) => [
					project,
					list.map((t) => ({
						by: t.by,
						branch: t.branch,
						tags: t.tags,
						pulls: t.pulls.length,
						work: t.work.map((w) => w.note !== null),
						asks: t.asks.length,
					})),
				]),
				lines: Object.entries(workPatterns.allocations).map(([user, lines]) => [
					user,
					lines.map((l) => [l.project, l.minutes, l.cadence, l.entries]),
				]),
				bots: Object.values(workPatterns.bots).map((b) => b.length),
				apps: instance.oauthApps.map((a) => [a.kind, a.scopes, a.approvedBy]),
			};
		};
		expect(shapeOf("demo-ja")).toEqual(shapeOf("demo"));
	});

	it("shows times only for members who log them", async () => {
		const { rows } = await build();
		const alice = rows("user").find((u) => u.name === "Alice Nakamura");
		for (const e of rows("workEntries")) {
			expect(e.startedAt === null).toBe(e.endedAt === null);
			if (e.userId !== alice?.id) expect(e.endedAt).toBeNull();
			else if ((e.entryDate as string) < "2026-06-18")
				expect(e.endedAt).not.toBeNull();
		}
	});

	it("lists a report's entries in the order the app does", async () => {
		const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
		const entry = (
			id: string,
			date: string,
			endedAt: Date | null,
			createdAt: Date,
		) => ({ id, date, endedAt, createdAt });
		const ordered = [
			entry("f", "2026-06-16", null, at(9)),
			entry("e", "2026-06-17", at(1), at(8)),
			entry("d", "2026-06-17", at(2), at(0)),
			entry("c", "2026-06-17", null, at(0)),
			entry("a", "2026-06-17", null, at(1)),
			entry("b", "2026-06-17", null, at(1)),
		];
		expect([...ordered].reverse().sort(compareReportEntries)).toEqual(ordered);

		// And a filed report follows it: Alice's day reads from its morning on.
		const { rows } = await build();
		const alice = rows("user").find((u) => u.name === "Alice Nakamura");
		const platform = rows("workspaces").find((w) => w.slug === "northwind");
		const report = rows("reports").find((r) => {
			const { workspaceIds, dateRange } = r.filters as Filters;
			return (
				r.ownerUserId === alice?.id &&
				workspaceIds[0] === platform?.id &&
				dateRange.from === "2026-06-17" &&
				dateRange.to === "2026-06-17"
			);
		});
		const content = rows("reportContent").find((c) => c.reportId === report?.id)
			?.content as string;
		const positions = rows("workEntries")
			.filter(
				(e) =>
					e.userId === alice?.id &&
					e.workspaceId === platform?.id &&
					e.entryDate === "2026-06-17" &&
					e.projectId ===
						rows("projects").find((p) => p.slug === "tooling")?.id,
			)
			.sort((a, b) => Number(a.endedAt) - Number(b.endedAt))
			.map((e) =>
				content.indexOf((e.description as string).replace("'", "&#39;")),
			);
		expect(positions.length).toBeGreaterThan(1);
		expect(positions).not.toContain(-1);
		expect(positions).toEqual([...positions].sort((a, b) => a - b));
	});

	it("registers a GitHub App and OAuth apps that cannot be used", async () => {
		const { rows } = await build();
		const [app] = rows("githubAppConfig");
		expect(app?.slug).toBe("northwind-spantail-demo");
		expect(app?.privateKeyEnc).toContain("not-a-key");
		expect(rows("oauthClient").length).toBeGreaterThanOrEqual(2);
		for (const client of rows("oauthClient"))
			expect(client.clientSecret ?? null).toBeNull();
		const bilal = rows("user").find((u) => u.name === "Bilal Rahman");
		expect(rows("oauthConsent").some((c) => c.userId === bilal?.id)).toBe(true);
	});

	it("has managers report their week and people talk about reports", async () => {
		const { rows } = await build();
		const weekly = rows("reports").filter((r) => {
			const { from, to } = (r.filters as Filters).dateRange;
			return Date.parse(to) - Date.parse(from) === 4 * 86_400_000;
		});
		expect(weekly.length).toBeGreaterThan(0);
		const commented = new Set(
			rows("reportComments").map((c) => c.reportContentId),
		);
		const reacted = new Set(
			rows("reportReactions").map((r) => r.reportContentId),
		);
		const bilal = rows("user").find((u) => u.name === "Bilal Rahman");
		// Both sides of a conversation have one to open.
		for (const side of ["senderUserId", "recipientUserId"])
			expect(
				rows("reportDeliveries").some(
					(d) =>
						d[side] === bilal?.id &&
						commented.has(d.reportContentId) &&
						reacted.has(d.reportContentId),
				),
			).toBe(true);
	});

	it("seeds the starter templates and references them from every report", async () => {
		const { rows } = await build();
		const templateRows = rows("reportTemplates");
		// Three starter templates, in the dataset's locale (demo → English),
		// enabled, with exactly one flagged default (Daily).
		expect(templateRows.length).toBe(3);
		expect(templateRows.every((t) => t.enabled === true)).toBe(true);
		expect(templateRows.filter((t) => t.isDefault === true)).toHaveLength(1);
		const templateIds = new Set(templateRows.map((t) => t.id));
		for (const report of rows("reports")) {
			expect(templateIds.has(report.templateId)).toBe(true);
		}
	});

	it("renders daily and monthly reports with a total and body", async () => {
		const { rows } = await build();
		const reports = rows("reports");
		// Each report has a version-1 content row holding its rendered body.
		const contentByReport = new Map(
			rows("reportContent").map((c) => [
				c.reportId as string,
				c.content as string,
			]),
		);
		expect(reports.length).toBeGreaterThan(0);
		for (const r of reports) {
			const content = contentByReport.get(r.id as string) as string;
			expect(content).toContain(r.name as string);
			// Seeded content carries the system YAML front-matter header (as the API
			// composes it), so the reading pane's "Show header" has data to display.
			expect(splitFrontMatter(content).frontMatter).not.toBeNull();
			expect(r.totalMinutes as number).toBeGreaterThan(0);
			expect(r.version).toBe(1);
		}
		// Monthly reports render with the English default template.
		const monthly = reports.find((r) =>
			String(r.name).startsWith("May 2026 — "),
		);
		expect(monthly).toBeDefined();
		expect(contentByReport.get(monthly?.id as string)).toContain("Total");
	});

	it("delivers reports to a workspace manager (never the sender)", async () => {
		const { rows } = await build();
		const deliveries = rows("reportDeliveries");
		const contentIds = new Set(rows("reportContent").map((c) => c.id));
		expect(deliveries.length).toBeGreaterThan(0);
		for (const d of deliveries) {
			expect(d.recipientUserId).not.toBe(d.senderUserId);
			// Every delivery references an existing content version.
			expect(contentIds.has(d.reportContentId)).toBe(true);
		}
	});

	it("delivers cross-workspace reports only to members of every workspace", async () => {
		const { rows } = await build();
		const reports = rows("reports");
		const deliveries = rows("reportDeliveries");

		// Membership: workspaceId -> set of member userIds.
		const membersByWs = new Map<string, Set<string>>();
		for (const m of rows("workspaceMembers")) {
			const set = membersByWs.get(m.workspaceId as string) ?? new Set<string>();
			set.add(m.userId as string);
			membersByWs.set(m.workspaceId as string, set);
		}
		const reportById = new Map(reports.map((r) => [r.id as string, r]));

		const crossWorkspace = reports.filter(
			(r) => (r.filters as { workspaceIds: string[] }).workspaceIds.length > 1,
		);
		expect(crossWorkspace.length).toBeGreaterThan(0);

		// Deliveries reference their report through the content version they
		// carried.
		const reportIdByContent = new Map(
			rows("reportContent").map((c) => [c.id as string, c.reportId as string]),
		);
		const reportIdOf = (d: Record<string, unknown>) =>
			reportIdByContent.get(d.reportContentId as string);

		const crossIds = new Set(crossWorkspace.map((r) => r.id));
		const crossDeliveries = deliveries.filter((d) =>
			crossIds.has(reportIdOf(d)),
		);
		// A cross-workspace report that exists purely to be undeliverable would
		// defeat the demo — these are actually sent.
		expect(crossDeliveries.length).toBeGreaterThan(0);

		for (const d of crossDeliveries) {
			const report = reportById.get(reportIdOf(d) as string);
			if (!report) throw new Error("expected a report for the delivery");
			const workspaceIds = (report.filters as { workspaceIds: string[] })
				.workspaceIds;
			for (const wsId of workspaceIds) {
				expect(membersByWs.get(wsId)?.has(d.recipientUserId as string)).toBe(
					true,
				);
			}
			expect(d.recipientUserId).not.toBe(d.senderUserId);
		}
	});

	it("publishes shares only for client monthly reports, each referencing its content version", async () => {
		const { rows } = await build();
		const shares = rows("reportShares");
		const contentById = new Map(
			rows("reportContent").map((c) => [c.id as string, c]),
		);
		const ownerByReport = new Map(
			rows("reports").map((r) => [r.id as string, r.ownerUserId as string]),
		);
		// Every share references an existing content version of its report and is
		// minted by that report's owner.
		for (const s of shares) {
			const content = contentById.get(s.reportContentId as string);
			expect(content).toBeDefined();
			expect(s.createdByUserId).toBe(
				ownerByReport.get(content?.reportId as string),
			);
		}
		// Resolves a share back to its report through the referenced version.
		const shareReportId = (s: Row): string =>
			contentById.get(s.reportContentId as string)?.reportId as string;

		// Northwind (internal) and Initech (Frank's solo workspace) are the two
		// non-client workspaces; client workspaces are Acme, Globex, and Meridian.
		const nonClientSlugs = new Set(["northwind", "initech"]);
		const nonClientWsIds = new Set(
			rows("workspaces")
				.filter((w) => nonClientSlugs.has(w.slug as string))
				.map((w) => w.id as string),
		);
		expect(
			nonClientWsIds.size,
			"non-client workspaces (northwind, initech) are missing",
		).toBe(2);
		const sharesByReport = new Map<string, number>();
		for (const s of shares) {
			const id = shareReportId(s);
			sharesByReport.set(id, (sharesByReport.get(id) ?? 0) + 1);
		}

		// Invariant: every monthly report in a client workspace has exactly one
		// share; a non-client monthly report has none. Deterministic NOW, so we can
		// assert exact counts without hard-coding a total.
		let clientMonthlies = 0;
		let nonClientMonthlies = 0;
		for (const r of rows("reports")) {
			const filters = r.filters as {
				workspaceIds: string[];
				dateRange: { from: string; to: string };
			};
			const isMonthly =
				filters.workspaceIds.length === 1 &&
				filters.dateRange.from.endsWith("-01") &&
				filters.dateRange.to >= filters.dateRange.from.replace(/-01$/, "-28");
			if (!isMonthly) continue;
			const shareCount = sharesByReport.get(r.id as string) ?? 0;
			if (nonClientWsIds.has(filters.workspaceIds[0] as string)) {
				nonClientMonthlies++;
				expect(shareCount).toBe(0);
			} else {
				clientMonthlies++;
				expect(shareCount).toBe(1);
			}
		}
		// Both branches are exercised by the demo world.
		expect(clientMonthlies).toBeGreaterThan(0);
		expect(nonClientMonthlies).toBeGreaterThan(0);
		expect(shares).toHaveLength(clientMonthlies);
	});

	it("seeds the Japanese starter templates for a -ja dataset", async () => {
		const { rows } = await build("demo-ja");
		// Three templates, and the rendered Japanese monthly report uses one ("合計").
		expect(rows("reportTemplates")).toHaveLength(3);
		const contentByReport = new Map(
			rows("reportContent").map((c) => [
				c.reportId as string,
				c.content as string,
			]),
		);
		const monthly = rows("reports").find((r) =>
			String(r.name).startsWith("2026年5月 — "),
		);
		expect(monthly).toBeDefined();
		expect(contentByReport.get(monthly?.id as string)).toContain("合計");
	});

	it("serializes to non-empty SQL", async () => {
		const { dataset } = await build();
		const sql = datasetToSql(dataset.tables);
		expect(sql).toContain('INSERT INTO "user"');
		expect(sql).toContain('INSERT INTO "work_entries"');
		expect(sql).toContain('INSERT INTO "report_deliveries"');
		expect(sql).toContain('INSERT INTO "agent_sessions"');
	});

	it("keeps every statement within D1's per-statement size limit", async () => {
		const { dataset } = await build();
		const sql = datasetToSql(dataset.tables);
		// Statements are `…;`-terminated and joined by a newline; a trailing "" is
		// dropped by the filter. D1 rejects any single statement over ~100 KB.
		const statements = sql.split(/;\n/).filter((s) => s.trim().length > 0);
		expect(statements.length).toBeGreaterThan(0);
		for (const stmt of statements) {
			expect(Buffer.byteLength(stmt, "utf8")).toBeLessThan(100_000);
		}
	});

	it("derives stable user, workspace and project ids across runs", async () => {
		const ids = (d: Awaited<ReturnType<typeof build>>["dataset"]) => {
			const find = (t: string) =>
				d.tables.find((x) => x.table === t)?.rows ?? [];
			return {
				users: find("user").map((r) => r.id),
				workspaces: find("workspaces").map((r) => r.id),
				projects: find("projects").map((r) => r.id),
			};
		};
		const a = ids((await build()).dataset);
		const b = ids(await generateDataset(NOW, dataDir("demo"), "en", "demo"));
		expect(a).toEqual(b);
		// v5 UUID shape, and distinct per entity.
		expect(a.users[0]).toMatch(
			/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
		);
		expect(new Set(a.users).size).toBe(a.users.length);
	});

	it("marks users, workspaces and projects with a committed R2 asset", async () => {
		// The shipped demo dataset ships an avatar per user, a logo per
		// workspace and an icon per project under examples/demo/r2/, so every row
		// is flagged.
		const { rows } = await build();
		for (const u of rows("user")) {
			expect(u.image).toMatch(/^[0-9a-f]{16}$/);
		}
		for (const w of rows("workspaces")) {
			expect(w.logoUrl).toMatch(
				/^\/api\/v2\/workspaces\/[0-9a-f-]+\/logo\?v=[0-9a-f]{16}$/,
			);
		}
		for (const p of rows("projects")) {
			expect(p.iconUrl).toMatch(
				/^\/api\/v2\/projects\/[0-9a-f-]+\/icon\?v=[0-9a-f]{16}$/,
			);
		}
	});
});
