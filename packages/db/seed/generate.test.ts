import { fileURLToPath, URL } from "node:url";
import { splitFrontMatter } from "@spantail/core";
import { describe, expect, it } from "vitest";

import { generateDataset } from "./generate";
import { loadConfig } from "./schema";
import { datasetToSql } from "./to-sql";

// Workspaces no longer store a timezone (it is a per-user concept now), but the
// seed still uses each workspace's configured timezone to generate realistic
// local work patterns. Tests read those generation timezones from the config.
function workspaceTimezones(
	dataDir: string,
	wsRows: Array<Record<string, unknown>>,
): Map<string, string> {
	const tzBySlug = new Map(
		loadConfig(dataDir).workspaces.map((w) => [w.slug, w.timezone]),
	);
	return new Map(
		wsRows.map((w) => {
			const slug = w.slug as string;
			const tz = tzBySlug.get(slug);
			// A missing timezone would silently bucket workspaces together; fail loud.
			if (!tz) throw new Error(`no seed timezone for workspace "${slug}"`);
			return [w.id as string, tz];
		}),
	);
}

type Row = Record<string, unknown>;

// Tests exercise the generator against the shipped English `demo` dataset.
const DEMO_DIR = fileURLToPath(
	new URL("../../../examples/demo/db/seed/", import.meta.url),
);
const DEMO_LOCALE = "en" as const;

// Mid-June: the activity window covers all of May, so May is the one completed
// month and weekday entries land throughout.
const NOW = new Date("2026-06-18T09:00:00Z");

async function build() {
	const dataset = await generateDataset(NOW, DEMO_DIR, DEMO_LOCALE, "demo");
	const rows = (name: string): Row[] =>
		dataset.tables.find((t) => t.table === name)?.rows ?? [];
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
			const count = items.filter((i) => i.repoFullName === repo).length;
			expect(count).toBeGreaterThanOrEqual(15);
			expect(count).toBeLessThanOrEqual(20);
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

	it("computes monthly periods in each workspace timezone", async () => {
		// 2026-07-01T00:00Z: Tokyo is already Jul 1 (June is complete locally),
		// while Los Angeles is still Jun 30 (June is not complete locally).
		const dataset = await generateDataset(
			new Date("2026-07-01T00:00:00Z"),
			DEMO_DIR,
			DEMO_LOCALE,
			"demo",
		);
		const rows = (name: string): Row[] =>
			dataset.tables.find((t) => t.table === name)?.rows ?? [];
		const tzById = workspaceTimezones(DEMO_DIR, rows("workspaces"));
		const juneTimezones = new Set<string | undefined>();
		for (const r of rows("reports")) {
			const filters = r.filters as {
				workspaceIds: string[];
				dateRange: { from: string; to: string };
			};
			// Monthly reports span more than a day and start on the 1st.
			if (
				filters.dateRange.from === "2026-06-01" &&
				filters.dateRange.to !== "2026-06-01"
			) {
				juneTimezones.add(tzById.get(filters.workspaceIds[0] ?? ""));
			}
		}
		expect(juneTimezones.has("Asia/Tokyo")).toBe(true);
		expect(juneTimezones.has("America/Los_Angeles")).toBe(false);
	});

	it("dates entries in the workspace timezone, not the author's home", async () => {
		// 06:00Z: Tokyo is already Fri 2026-06-19; Los Angeles is still Thu 06-18.
		const dataset = await generateDataset(
			new Date("2026-06-19T06:00:00Z"),
			DEMO_DIR,
			DEMO_LOCALE,
			"demo",
		);
		const rows = (name: string): Row[] =>
			dataset.tables.find((t) => t.table === name)?.rows ?? [];
		const tzById = workspaceTimezones(DEMO_DIR, rows("workspaces"));
		const maxByTz = new Map<string, string>();
		for (const e of rows("workEntries")) {
			const tz = tzById.get(e.workspaceId as string) ?? "";
			const date = e.entryDate as string;
			if (!maxByTz.has(tz) || date > (maxByTz.get(tz) ?? "")) {
				maxByTz.set(tz, date);
			}
		}
		expect(maxByTz.get("Asia/Tokyo")).toBe("2026-06-19");
		expect(maxByTz.get("America/Los_Angeles")).toBe("2026-06-18");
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
			String(r.name).startsWith("Monthly report"),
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
				filters.dateRange.from < filters.dateRange.to;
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
		const demoJaDir = fileURLToPath(
			new URL("../../../examples/demo-ja/db/seed/", import.meta.url),
		);
		const dataset = await generateDataset(NOW, demoJaDir, "ja", "demo-ja");
		const rows = (name: string): Row[] =>
			dataset.tables.find((t) => t.table === name)?.rows ?? [];
		// Three templates, and the rendered Japanese monthly report uses one ("合計").
		expect(rows("reportTemplates")).toHaveLength(3);
		const contentByReport = new Map(
			rows("reportContent").map((c) => [
				c.reportId as string,
				c.content as string,
			]),
		);
		const monthly = rows("reports").find((r) =>
			String(r.name).startsWith("月報"),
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

	it("derives stable user/workspace ids across runs", async () => {
		const ids = (d: Awaited<ReturnType<typeof build>>["dataset"]) => {
			const find = (t: string) =>
				d.tables.find((x) => x.table === t)?.rows ?? [];
			return {
				users: find("user").map((r) => r.id),
				workspaces: find("workspaces").map((r) => r.id),
			};
		};
		const a = ids((await build()).dataset);
		const b = ids((await build()).dataset);
		expect(a).toEqual(b);
		// v5 UUID shape, and distinct per entity.
		expect(a.users[0]).toMatch(
			/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
		);
		expect(new Set(a.users).size).toBe(a.users.length);
	});

	it("marks users/workspaces with a committed R2 asset", async () => {
		// The shipped demo dataset ships an avatar per user and a logo per
		// workspace under examples/demo/r2/, so every row is flagged.
		const { rows } = await build();
		for (const u of rows("user")) {
			expect(u.image).toMatch(/^[0-9a-f]{16}$/);
		}
		for (const w of rows("workspaces")) {
			expect(w.logoUrl).toMatch(
				/^\/api\/v2\/workspaces\/[0-9a-f-]+\/logo\?v=[0-9a-f]{8}$/,
			);
		}
	});
});
