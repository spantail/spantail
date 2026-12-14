import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
	type AgentProviderAccountFacts,
	type AgentSessionProduct,
	type AiAgentSummary,
	aiAgentAccount,
	aiAgentAccountKey,
	buildReportFrontMatter,
	generateShareToken,
	lastDayOfMonth,
	type ReportContextInput,
	type ReportFilters,
	renderReport,
	shiftDays,
	todayInTimezone,
	type WorkEntrySource,
	zonedDateTimeToUtc,
} from "@spantail/core";
import { defaultTemplates } from "@spantail/templates/node";
import { hashPassword } from "better-auth/crypto";

import { seedR2Dir } from "./exec";
import { deterministicId } from "./ids";
import {
	type AgentLine,
	type BotLine,
	type Cadence,
	type Language,
	loadConfig,
	type SeedConfig,
} from "./schema";

const WINDOW_DAYS = 61;

type GithubRefKind = BotLine["refs"];

type Row = Record<string, unknown>;

export interface SeededTable {
	/** Drizzle schema property name on the `schema` namespace export. */
	table: string;
	rows: Row[];
}

export interface Dataset {
	/** In dependency order so a single SQL file inserts cleanly. */
	tables: SeededTable[];
	credentials: Array<{ name: string; email: string; password: string }>;
	summary: Record<string, number>;
}

interface ResolvedUser {
	id: string;
	key: string;
	name: string;
	email: string;
}
interface ResolvedWorkspace {
	id: string;
	key: string;
	slug: string;
	name: string;
	timezone: string;
	language: Language;
	client: boolean;
}
interface ResolvedProject {
	id: string;
	key: string;
	slug: string;
	name: string;
	activities: string[];
	workspace: ResolvedWorkspace;
}
interface EntryRecord {
	id: string;
	user: ResolvedUser;
	workspace: ResolvedWorkspace;
	project: ResolvedProject;
	date: string;
	minutes: number;
	description: string;
	tags: string[];
}

function pick<T>(pool: T[], index: number): T {
	return pool[index % pool.length] as T;
}

/** Deterministic 32-bit FNV-1a hash; keeps per-day jitter reproducible. */
function hashString(s: string): number {
	let h = 0x811c9dc5;
	for (let i = 0; i < s.length; i++) {
		h ^= s.charCodeAt(i);
		h = Math.imul(h, 0x01000193);
	}
	return h >>> 0;
}

// A distinct, deterministic sign-in password per user (salted by email, which is
// unique across datasets). Long and mixed-class so 1Password/Chrome don't flag it
// as reused or weak; printed by `db:seed` so a tester can copy the pair. Demo
// data only — these are local credentials, not secrets.
function passwordForEmail(email: string): string {
	const local = email.split("@")[0] ?? email;
	const label = local.charAt(0).toUpperCase() + local.slice(1);
	const suffix = hashString(`pw:${email}`)
		.toString(36)
		.padStart(7, "0")
		.slice(-6);
	return `Spantail-${label}-${suffix}`;
}

/** Rounds minutes to the nearest quarter hour, never below 15. */
function roundMinutes(n: number): number {
	return Math.max(15, Math.round(n / 15) * 15);
}

// Per-line daily multipliers (mean 1.0, so a line's baseline is its honest
// typical) with enough spread that daily totals rise and fall around ~8h
// instead of sitting flat.
const MINUTE_FACTORS = [0.75, 0.9, 1, 1, 1.1, 1.25];

// Weighted client channels for demo entries: mostly the web SPA, with enough
// cli/mcp/api mixed in that the source badge is meaningful in the demo.
const SOURCE_POOL: WorkEntrySource[] = [
	"web",
	"web",
	"web",
	"web",
	"web",
	"web",
	"cli",
	"cli",
	"mcp",
	"api",
];

/** Whether a `cadence` line is worked on a given day (deterministic). */
function cadenceActive(
	cadence: Cadence,
	userKey: string,
	date: string,
	projectKey: string,
): boolean {
	if (cadence === "daily") return true;
	const h = hashString(`${cadence}:${userKey}:${date}:${projectKey}`);
	if (cadence === "often") return h % 3 !== 0; // most days
	if (cadence === "weekly") return h % 5 === 0; // ~once a week
	return h % 6 === 0; // occasional — a few days a month
}

interface SeedModelUsage {
	model: string;
	inputTokens: number;
	outputTokens: number;
	cacheReadTokens: number;
	cacheCreationTokens: number;
}

/** The facts of a seeded agent session that a report renders. */
interface SeedSessionRow {
	id: string;
	userId: string;
	product: AgentSessionProduct;
	agentId: string;
	claimedBotName: string | null;
	title: string | null;
	startedAt: Date;
	endedAt: Date;
	agentTimeMs: number | null;
	usage: SeedModelUsage[] | null;
	refs: string[] | null;
}

/**
 * A session's usage, with a fifth of each kind moved to a subagent's smaller
 * model when `subagent` is set; the session's totals stay the same.
 */
function splitSubagentModel(
	main: SeedModelUsage,
	subagent: boolean,
): SeedModelUsage[] {
	if (!subagent) return [main];
	const share = (n: number) => Math.round(n / 5);
	const sub: SeedModelUsage = {
		model: "claude-haiku-4-5",
		inputTokens: share(main.inputTokens),
		outputTokens: share(main.outputTokens),
		cacheReadTokens: share(main.cacheReadTokens),
		cacheCreationTokens: share(main.cacheCreationTokens),
	};
	return [
		{
			model: main.model,
			inputTokens: main.inputTokens - sub.inputTokens,
			outputTokens: main.outputTokens - sub.outputTokens,
			cacheReadTokens: main.cacheReadTokens - sub.cacheReadTokens,
			cacheCreationTokens: main.cacheCreationTokens - sub.cacheCreationTokens,
		},
		sub,
	];
}

function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V): void {
	const existing = map.get(key);
	if (existing) existing.push(value);
	else map.set(key, [value]);
}

/** Mon–Fri (UTC calendar weekday of a YYYY-MM-DD date). */
function isWeekday(date: string): boolean {
	const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
	return dow >= 1 && dow <= 5;
}

function toEngineEntry(e: EntryRecord): ReportContextInput["entries"][number] {
	return {
		id: e.id,
		workspaceId: e.workspace.id,
		projectId: e.project.id,
		userId: e.user.id,
		entryDate: e.date,
		durationMinutes: e.minutes,
		description: e.description,
		note: null,
		tags: e.tags,
	};
}

/**
 * Builds the full demo dataset for a given "now". Pure and deterministic apart
 * from the random ids/share tokens, so it is unit-testable with a fixed clock.
 */
export async function generateDataset(
	now: Date,
	dataDir: string,
	locale: Language,
	datasetName: string,
): Promise<Dataset> {
	const config = loadConfig(dataDir);

	// Committed R2 assets mirror the bucket 1:1; a file's presence is the single
	// source of truth for whether a seeded user/workspace has an avatar/logo.
	const r2Dir = seedR2Dir(datasetName);
	const hasAvatar = (userId: string) =>
		existsSync(join(r2Dir, "avatars", userId));
	const hasLogo = (workspaceId: string) =>
		existsSync(join(r2Dir, "workspaces", workspaceId, "logo"));

	// Anchor account/workspace creation comfortably before the activity window.
	const baseCreatedAt = new Date(now.getTime() - 90 * 86_400_000);

	// --- Workspaces ---------------------------------------------------------
	const wsByKey = new Map<string, ResolvedWorkspace>();
	const workspaceRows: Row[] = [];
	for (const w of config.workspaces) {
		const ws: ResolvedWorkspace = {
			id: deterministicId(`${datasetName}:workspace:${w.key}`),
			key: w.key,
			slug: w.slug,
			name: w.name,
			timezone: w.timezone,
			language: w.language,
			client: w.client,
		};
		wsByKey.set(w.key, ws);
		workspaceRows.push({
			id: ws.id,
			slug: ws.slug,
			name: ws.name,
			accentColor: w.accentColor,
			// The full app-relative URL the client uses as the logo <img> src; the
			// "?v=" cache-buster is a stable slice of the (deterministic) id.
			logoUrl: hasLogo(ws.id)
				? `/api/v2/workspaces/${ws.id}/logo?v=${ws.id.slice(0, 8)}`
				: null,
			settings: {},
			createdAt: baseCreatedAt,
			archivedAt: null,
		});
	}

	// --- Users + credential accounts ---------------------------------------
	const usersByKey = new Map<string, ResolvedUser>();
	const userRows: Row[] = [];
	const accountRows: Row[] = [];
	const credentials: Array<{ name: string; email: string; password: string }> =
		[];
	for (const u of config.users) {
		const id = deterministicId(`${datasetName}:user:${u.key}`);
		const user: ResolvedUser = {
			id,
			key: u.key,
			name: u.name,
			email: u.email,
		};
		usersByKey.set(u.key, user);
		userRows.push({
			id,
			name: u.name,
			email: u.email,
			emailVerified: true,
			// A non-URL cache-buster token means "has an R2 avatar"; the app then
			// serves it from `avatars/<id>`. Derived from the id so it stays stable.
			image: hasAvatar(id) ? id.replace(/-/g, "").slice(0, 16) : null,
			isAdmin: u.isAdmin,
			canManageTemplates: u.canManageTemplates,
			createdAt: baseCreatedAt,
			updatedAt: baseCreatedAt,
		});
		const plainPassword = passwordForEmail(u.email);
		credentials.push({ name: u.name, email: u.email, password: plainPassword });
		accountRows.push({
			id: randomUUID(),
			accountId: id,
			providerId: "credential",
			userId: id,
			password: await hashPassword(plainPassword),
			createdAt: baseCreatedAt,
			updatedAt: baseCreatedAt,
		});
	}

	// --- Memberships + per-workspace manager (report recipient) -------------
	const memberRows: Row[] = [];
	const managerByWs = new Map<string, ResolvedUser>();
	const workspacesByUser = new Map<string, ResolvedWorkspace[]>();
	// ws.key -> set of member user.keys, for resolving cross-workspace recipients.
	const memberKeysByWs = new Map<string, Set<string>>();
	for (const m of config.members) {
		const ws = wsByKey.get(m.workspace);
		const user = usersByKey.get(m.user);
		if (!ws || !user) throw new Error("dangling member reference");
		memberRows.push({
			workspaceId: ws.id,
			userId: user.id,
			role: m.role,
			createdAt: baseCreatedAt,
		});
		const members = memberKeysByWs.get(ws.key) ?? new Set<string>();
		members.add(user.key);
		memberKeysByWs.set(ws.key, members);
		// owner wins over admin as the manager.
		if (
			m.role === "owner" ||
			(m.role === "admin" && !managerByWs.has(ws.key))
		) {
			managerByWs.set(ws.key, user);
		}
		const list = workspacesByUser.get(user.key) ?? [];
		list.push(ws);
		workspacesByUser.set(user.key, list);
	}

	// Timezone is per-user: give each demo user their primary (first-joined)
	// workspace's timezone, so their seeded work dates read coherently on the
	// home timeline. Users with no membership fall back to the UTC default (null).
	for (const [key, user] of usersByKey) {
		const home = workspacesByUser.get(key)?.[0];
		const row = userRows.find((r) => r.id === user.id);
		if (row) row.timezone = home?.timezone ?? null;
	}

	// --- Projects -----------------------------------------------------------
	const projByKey = new Map<string, ResolvedProject>();
	const projectRows: Row[] = [];
	for (const p of config.projects) {
		const ws = wsByKey.get(p.workspace);
		if (!ws) throw new Error(`unknown workspace for project ${p.key}`);
		const proj: ResolvedProject = {
			id: randomUUID(),
			key: p.key,
			slug: p.slug,
			name: p.name,
			activities: p.activities,
			workspace: ws,
		};
		projByKey.set(p.key, proj);
		projectRows.push({
			id: proj.id,
			workspaceId: ws.id,
			slug: p.slug,
			name: p.name,
			description: p.description ?? null,
			hue: p.hue,
			status: "active",
			createdAt: baseCreatedAt,
			archivedAt: null,
		});
	}

	// --- Project members ----------------------------------------------------
	// Project access starts empty in production; the demo seeds every workspace
	// member into every project in their workspace so demo data is fully visible
	// and the seeded reports (scoped to each member's projects) still render.
	const projectMemberRows: Row[] = [];
	for (const proj of projByKey.values()) {
		for (const userKey of memberKeysByWs.get(proj.workspace.key) ?? []) {
			const user = usersByKey.get(userKey);
			if (!user) throw new Error("dangling project member reference");
			projectMemberRows.push({
				projectId: proj.id,
				userId: user.id,
				createdAt: baseCreatedAt,
			});
		}
	}

	// --- Templates (starter catalog: Daily, Weekly, Monthly) ---------------
	// The instance-scoped starter templates, seeded from @spantail/templates in
	// the dataset's `locale`. (In production the same catalog is seeded at
	// instance bootstrap in the first admin's locale.) Only Daily carries
	// isDefault, keeping the one-default invariant.
	const seedLocale = locale;
	const author =
		[...usersByKey.values()].find((u) => {
			const cfg = config.users.find((c) => c.key === u.key);
			return cfg?.canManageTemplates || cfg?.isAdmin;
		}) ?? [...usersByKey.values()][0];
	const templateRows: Row[] = [];
	const templatesByKey = new Map<string, { id: string; body: string }>();
	for (const t of defaultTemplates) {
		if (t.locale !== seedLocale) continue;
		const id = randomUUID();
		templateRows.push({
			id,
			name: t.name,
			description: t.description,
			body: t.body,
			enabled: true,
			isDefault: t.isDefault,
			nameTemplate: t.nameTemplate,
			noteTemplate: t.noteTemplate,
			defaultDateRange: t.defaultDateRange,
			createdBy: author?.id ?? null,
			createdAt: baseCreatedAt,
			updatedAt: baseCreatedAt,
		});
		templatesByKey.set(t.key, { id, body: t.body });
	}
	// Pick a seeded template by catalog key; each report renders through the one
	// whose type matches its period (daily reports → Daily, etc.).
	const templateFor = (key: "daily" | "weekly" | "monthly") => {
		const template = templatesByKey.get(key);
		if (!template)
			throw new Error(
				`no ${seedLocale} "${key}" template in @spantail/templates`,
			);
		return template;
	};

	// --- Work entries (last 61 days, weekdays, ~8h/day) --------------------
	// entry_date is the workspace-local date, so a member's work in a client
	// workspace is dated in that workspace's timezone (not the member's home).
	const weekdaysByTz = new Map<string, string[]>();
	const weekdaysFor = (timezone: string): string[] => {
		const cached = weekdaysByTz.get(timezone);
		if (cached) return cached;
		const anchor = todayInTimezone(timezone, now);
		const dates: string[] = [];
		for (let back = WINDOW_DAYS - 1; back >= 0; back--) {
			const date = shiftDays(anchor, -back);
			if (isWeekday(date)) dates.push(date);
		}
		weekdaysByTz.set(timezone, dates);
		return dates;
	};

	const entryRows: Row[] = [];
	// user.key -> ws.key -> entries (drives both daily and monthly reports)
	const entriesByUserWs = new Map<string, Map<string, EntryRecord[]>>();

	for (const user of usersByKey.values()) {
		const allocation = config.workPatterns.allocations[user.key] ?? [];
		const byWs = new Map<string, EntryRecord[]>();
		entriesByUserWs.set(user.key, byWs);

		allocation.forEach((line) => {
			const project = projByKey.get(line.project);
			if (!project) throw new Error(`unknown project ${line.project}`);
			const { timezone, language } = project.workspace;
			const tagPool = config.workPatterns.tags[language];
			const workedDates = weekdaysFor(timezone).filter(
				(date) =>
					// A whole day off (~1 weekday in 18), taken consistently across
					// the member's projects so the day simply has no entries.
					hashString(`off:${user.key}:${date}`) % 18 !== 0 &&
					// Non-daily lines (internal / help work) only land on some days.
					cadenceActive(line.cadence, user.key, date, project.key),
			);
			const timedFrom = line.timedDays
				? workedDates[Math.max(0, workedDates.length - line.timedDays)]
				: undefined;
			workedDates.forEach((date) => {
				// Timed days lay the entries out back to back from 09:00.
				let clock =
					timedFrom && date >= timedFrom
						? Date.parse(zonedDateTimeToUtc(date, "09:00", timezone))
						: null;
				const seed = `${user.key}:${date}:${project.key}`;
				const total =
					line.minutes * pick(MINUTE_FACTORS, hashString(`min:${seed}`));
				const [fewest, most] =
					typeof line.entries === "number"
						? [line.entries, line.entries]
						: line.entries;
				const count =
					fewest + (hashString(`count:${seed}`) % (most - fewest + 1));
				// Uneven pieces (weights 2..4), so a split day mixes short and long
				// entries.
				const weights = Array.from(
					{ length: count },
					(_, i) => 2 + (hashString(`w:${seed}:${i}`) % 3),
				);
				const weightSum = weights.reduce((a, b) => a + b, 0);
				const activityIndex = hashString(`act:${seed}`);
				weights.forEach((weight, i) => {
					const pieceSeed = i === 0 ? seed : `${seed}:${i}`;
					const minutes = roundMinutes((total * weight) / weightSum);
					const description = pick(project.activities, activityIndex + i);
					const tagIndex = hashString(`tag:${pieceSeed}`);
					const tags = [pick(tagPool, tagIndex)];
					// ~1 entry in 3 carries a second, distinct tag.
					if (hashString(`tag2:${pieceSeed}`) % 3 === 0) {
						const second = pick(tagPool, tagIndex + 1);
						if (second !== tags[0]) tags.push(second);
					}
					const record: EntryRecord = {
						id: randomUUID(),
						user,
						workspace: project.workspace,
						project,
						date,
						minutes,
						description,
						tags,
					};
					const logged = Date.parse(
						zonedDateTimeToUtc(date, "18:00", timezone),
					);
					// A timed day's pieces are logged in reverse, the last piece first,
					// and keep both times, the start only, or the end only, in turn.
					const createdAt = new Date(
						clock === null ? logged : logged + (count - 1 - i) * 60_000,
					);
					const start = clock;
					if (clock !== null) clock += minutes * 60_000;
					const startedAt =
						start === null || i % 3 === 2 ? null : new Date(start);
					const endedAt =
						clock === null || i % 3 === 1 ? null : new Date(clock);
					entryRows.push({
						id: record.id,
						workspaceId: project.workspace.id,
						projectId: project.id,
						userId: user.id,
						entryDate: date,
						durationMinutes: minutes,
						startedAt,
						endedAt,
						description,
						note: null,
						tags,
						source: pick(SOURCE_POOL, hashString(`src:${pieceSeed}`)),
						createdAt,
						updatedAt: createdAt,
					});
					pushTo(byWs, project.workspace.key, record);
				});
			});
		});
	}

	// --- Instance settings (singleton) -------------------------------------
	const instanceRows: Row[] = [
		{
			id: "singleton",
			emailEnabled: config.instance.emailEnabled,
			emailFromAddress: null,
			emailFromName: null,
			googleOAuthEnabled: config.instance.googleOAuthEnabled,
			githubOAuthEnabled: config.instance.githubOAuthEnabled,
			googleAllowedDomains: [],
			updatedAt: baseCreatedAt,
		},
	];

	// --- GitHub issues and pull requests -------------------------------------
	// Each project with a `repo` gets the repository linked and 15–20 items,
	// numbered in the order they were opened across the window: about two pull
	// requests per issue, the older three quarters closed or merged. A work
	// entry or a session on a day names the items open around that day.
	const repoMappingRows: Row[] = [];
	const githubItemRows: Row[] = [];
	const workEntryGithubLinkRows: Row[] = [];
	const itemsByProject = new Map<
		string,
		Array<{ number: number; kind: "issue" | "pull_request" }>
	>();
	for (const p of config.projects) {
		const project = projByKey.get(p.key) as ResolvedProject;
		if (!p.repo) continue;
		repoMappingRows.push({
			id: randomUUID(),
			repoFullName: p.repo,
			repoId: null,
			projectId: project.id,
			workspaceId: project.workspace.id,
			source: "manual",
			installationId: null,
			createdAt: baseCreatedAt,
		});
		const count = 15 + (hashString(`items:${p.repo}`) % 6);
		const firstNumber = 20 + (hashString(`first:${p.repo}`) % 180);
		const items: Array<{ number: number; kind: "issue" | "pull_request" }> = [];
		for (let k = 0; k < count; k++) {
			const kind = k % 3 === 0 ? "issue" : "pull_request";
			const activity = pick(project.activities, k);
			const part = Math.floor(k / project.activities.length) + 1;
			const title =
				part === 1
					? activity
					: project.workspace.language === "ja"
						? `${activity}（その${part}）`
						: `${activity} (part ${part})`;
			const done = k < Math.floor(count * 0.75);
			const state = !done
				? "open"
				: kind === "issue"
					? "closed"
					: k % 5 === 0
						? "closed"
						: "merged";
			items.push({ number: firstNumber + k, kind });
			githubItemRows.push({
				repoFullName: p.repo,
				number: firstNumber + k,
				kind,
				title,
				state,
				updatedAt: now,
			});
		}
		itemsByProject.set(project.key, items);
	}
	/**
	 * The repository and the one or two items a project's work names on a day,
	 * of one kind when `kind` says so.
	 */
	const githubItemsOn = (
		project: ResolvedProject,
		date: string,
		seed: string,
		kind: GithubRefKind = "any",
	): { repo: string; numbers: number[] } | null => {
		const repo = config.projects.find((p) => p.key === project.key)?.repo;
		const numbers = (itemsByProject.get(project.key) ?? [])
			.filter((item) => kind === "any" || item.kind === kind)
			.map((item) => item.number);
		if (!repo || numbers.length === 0) return null;
		const days = weekdaysFor(project.workspace.timezone);
		const position = Math.max(0, days.indexOf(date)) / days.length;
		const at = Math.floor(position * numbers.length);
		const picked = [numbers[at] as number];
		const next = numbers[at + 1];
		if (next !== undefined && hashString(`second:${seed}`) % 3 === 0)
			picked.push(next);
		return { repo, numbers: picked };
	};
	// About a third of the work entries name one or two items.
	for (const byWs of entriesByUserWs.values()) {
		for (const entries of byWs.values()) {
			for (const entry of entries) {
				const seed = `${entry.user.key}:${entry.date}:${entry.project.key}:${entry.description}`;
				if (hashString(`ghlink:${seed}`) % 3 !== 0) continue;
				const items = githubItemsOn(entry.project, entry.date, seed);
				if (!items) continue;
				for (const number of items.numbers) {
					workEntryGithubLinkRows.push({
						workEntryId: entry.id,
						repoFullName: items.repo,
						number,
						createdAt: new Date(
							zonedDateTimeToUtc(entry.date, "18:00", entry.workspace.timezone),
						),
					});
				}
			}
		}
	}

	// --- Signed-in devices, agents, bots, and their sessions ------------------
	// Sessions as V2 ingest writes them, from each member's `devices`, `agents`
	// and `bots` lines. Agents are registered from the provider account facts a
	// session reports, keyed like ingest (`aiAgentAccountKey`), in line order —
	// so a member's second seat of a product shows as its "2". A session works on
	// one of the line's projects and names that day's GitHub items; a share lands
	// in Other, sessions from an environment token carry OTel facts only (no
	// title, branch, bot or explicit destination), the unknown agent's carry no
	// tokens, and a few Codex ones lost theirs. Account ids are opaque demo
	// values.
	const ingestTokenRows: Row[] = [];
	const aiAgentRows: Row[] = [];
	const agentSessionRows: Row[] = [];
	// Provenance links from work entries to the agent sessions they were logged
	// from.
	const workEntryAgentEntryRows: Row[] = [];
	// Each agent as a report names it, and the sessions on a project, for the
	// seeded reports below to render like the live report route.
	const agentSummaries = new Map<string, AiAgentSummary>();
	const projectSessions: Array<{
		project: ResolvedProject;
		row: SeedSessionRow;
	}> = [];

	const AGENT_MODEL = "claude-opus-4-8";
	const SESSION_SLOTS = ["09:40", "11:15", "13:50", "15:30", "17:05"];
	const { devices, agents, bots } = config.workPatterns;
	for (const [userKey, lines] of Object.entries(agents)) {
		const user = usersByKey.get(userKey) as ResolvedUser;
		const allocated = (config.workPatterns.allocations[userKey] ?? []).map(
			(line) => line.project,
		);
		const home = (workspacesByUser.get(userKey) ?? [])[0] as ResolvedWorkspace;
		const today = todayInTimezone(home.timezone, now);
		const days = weekdaysFor(home.timezone);
		const windowStart = new Date(
			zonedDateTimeToUtc(days[0] as string, "00:00", home.timezone),
		);
		const accountId = (label: string) =>
			deterministicId(`seed-account:${userKey}:${label}`);
		const projectsOf = (keys: string[]) =>
			keys.map((key) => projByKey.get(key) as ResolvedProject);

		const tokens = new Map<
			string,
			{ row: Row; revokedAt: Date | null; environment: boolean }
		>();
		for (const device of devices[userKey] ?? []) {
			const revokedAt = device.revokedAfterDays
				? new Date(windowStart.getTime() + device.revokedAfterDays * 86_400_000)
				: null;
			const row: Row = {
				id: randomUUID(),
				userId: user.id,
				kind: device.kind,
				machineName: device.name,
				tokenHash: createHash("sha256").update(randomUUID()).digest("hex"),
				lastUsedAt: null,
				revokedAt,
				// An environment token gets the default 90-day expiry.
				expiresAt:
					device.kind === "environment"
						? new Date(windowStart.getTime() + 90 * 86_400_000)
						: null,
				createdAt: windowStart,
			};
			ingestTokenRows.push(row);
			tokens.set(device.name, {
				row,
				revokedAt,
				environment: device.kind === "environment",
			});
		}

		const registered = new Map<
			string,
			{
				id: string;
				line: AgentLine;
				product: AgentSessionProduct;
				facts: AgentProviderAccountFacts | null;
			}
		>();
		lines.forEach((line, lineIndex) => {
			const product: AgentSessionProduct =
				line.agent === "codex-seat" ? "codex" : "claude_code";
			const facts: AgentProviderAccountFacts | null =
				line.agent === "claude-seat"
					? {
							accountUuid: accountId(`claude:${line.account}`),
							organizationId: accountId(`claude-org:${line.account}`),
							plan: line.account === "main" ? "max" : "team",
						}
					: line.agent === "codex-seat"
						? { accountId: accountId(`codex:${line.account}`), plan: "plus" }
						: line.agent === "claude-api-key"
							? { provider: line.provider ?? "bedrock" }
							: null;
			const id = randomUUID();
			aiAgentRows.push({
				id,
				userId: user.id,
				product,
				accountKey: aiAgentAccountKey(product, facts),
				name: line.name ?? null,
				// Registered in line order, a minute apart.
				createdAt: new Date(windowStart.getTime() + lineIndex * 60_000),
			});
			registered.set(line.account, { id, line, product, facts });
		});
		// A seat's ordinal is its place among the member's seats of the same
		// product, when there are several (as `listAiAgentSummaries` counts it).
		const kindOf = (a: {
			product: AgentSessionProduct;
			facts: AgentProviderAccountFacts | null;
		}) => aiAgentAccount(aiAgentAccountKey(a.product, a.facts)).kind;
		for (const agent of registered.values()) {
			const kind = kindOf(agent);
			const seats = [...registered.values()].filter(
				(a) => a.product === agent.product && kindOf(a) === "seat",
			);
			agentSummaries.set(agent.id, {
				id: agent.id,
				product: agent.product,
				kind,
				name: agent.line.name ?? null,
				ordinal:
					kind === "seat" && seats.length > 1 ? seats.indexOf(agent) + 1 : null,
			});
		}

		const addSession = (
			agent: {
				id: string;
				line: AgentLine;
				product: AgentSessionProduct;
				facts: AgentProviderAccountFacts | null;
			},
			date: string,
			slot: string,
			project: ResolvedProject | null,
			bot: { name: string; refs: GithubRefKind } | null,
		) => {
			const { line, product } = agent;
			const roll = (label: string) =>
				hashString(
					`v2:${userKey}:${line.account}:${bot?.name}:${date}:${slot}:${label}`,
				);
			const startMs = new Date(
				zonedDateTimeToUtc(date, slot, home.timezone),
			).getTime();
			if (startMs > now.getTime()) return;
			// The device it arrived from: one still signed in at the time.
			const live = line.devices
				.map((name) => tokens.get(name))
				.filter((t) => t && !(t.revokedAt && t.revokedAt.getTime() <= startMs));
			const token = live.length ? pick(live, roll("device")) : undefined;
			if (!token) return;
			const otel = token.environment;
			const unknownAccount = line.agent === "claude-unknown";
			const ws = project?.workspace ?? null;
			const titleProject =
				project ?? pick(projectsOf(allocated), roll("title"));
			const items = project
				? githubItemsOn(project, date, `${userKey}:${date}:${slot}`, bot?.refs)
				: null;
			const repo = project
				? (config.projects.find((p) => p.key === project.key)?.repo ?? null)
				: (line.otherRepo ?? null);
			const minutes = 12 + (roll("len") % 70);
			const scale =
				line.agent === "codex-seat"
					? 3
					: line.agent === "claude-api-key"
						? 1
						: 2;
			// The unknown agent's sessions arrive through hooks only: no tokens.
			// A few Codex sessions lost their usage with an OTel export: unknown,
			// never 0.
			const unknownUsage =
				unknownAccount || (product === "codex" && roll("lost") % 5 === 1);
			const model = product === "codex" ? "gpt-5.5-codex" : AGENT_MODEL;
			const sessionRowId = randomUUID();
			const endMs = startMs + minutes * 60_000;
			const sessionRow = {
				id: sessionRowId,
				userId: user.id,
				product,
				agentId: agent.id,
				ingestTokenId: token.row.id,
				productSessionId: `seed-v2-${userKey}-${line.account}-${bot?.name ?? product}-${date}-${slot}`,
				workspaceId: ws?.id ?? null,
				projectId: project?.id ?? null,
				destinationSource: !ws ? null : bot ? "explicit" : "mapping",
				claimedBotName: bot?.name ?? null,
				repositoryUrl: repo ? `https://github.com/${repo}` : null,
				title: otel ? null : pick(titleProject.activities, roll("act")),
				branches: otel ? null : [`agent/${userKey}-${roll("br") % 100}`],
				refs:
					!otel && items && (bot || roll("pr") % 2 === 0)
						? items.numbers.map((n) => `github:${items.repo}#${n}`)
						: null,
				providerAccount: agent.facts,
				usage: unknownUsage
					? null
					: splitSubagentModel(
							{
								model,
								inputTokens: scale * (8_000 + (roll("in") % 40_000)),
								outputTokens: scale * (1_500 + (roll("out") % 9_000)),
								cacheReadTokens: scale * (50_000 + (roll("cr") % 400_000)),
								cacheCreationTokens: scale * (roll("cc") % 20_000),
							},
							// A third of the Claude Code sessions ran a subagent on a
							// smaller model, so the panel's per-model table has a total.
							product === "claude_code" && roll("sub") % 3 === 0,
						),
				agentTimeMs: unknownUsage ? null : minutes * 45_000,
				startedAt: new Date(startMs),
				endedAt: new Date(endMs),
				createdAt: new Date(startMs),
				updatedAt: new Date(endMs),
			};
			agentSessionRows.push(sessionRow);
			if (project) projectSessions.push({ project, row: sessionRow });
			const lastUsed = token.row.lastUsedAt as Date | null;
			if (!lastUsed || lastUsed.getTime() < endMs)
				token.row.lastUsedAt = new Date(endMs);
			// About half of a member's own sessions on a project were logged as one
			// of that day's work entries on it, so the detail panel lists linked
			// entries. Bots and CI log no work.
			if (!project || bot || otel || roll("link") % 2 !== 0) return;
			const dayEntry = entriesByUserWs
				.get(userKey)
				?.get(project.workspace.key)
				?.find((e) => e.date === date && e.project.key === project.key);
			if (dayEntry) {
				workEntryAgentEntryRows.push({
					workEntryId: dayEntry.id,
					agentSessionId: sessionRowId,
					createdAt: new Date(endMs),
				});
			}
		};

		/** The days and times a line's sessions start, `perDay` on average. */
		const startsPerDay = (seed: string, perDay: number, within: string[]) => {
			const starts: Array<{ date: string; slot: string }> = [];
			for (const date of within) {
				const extra =
					(hashString(`extra:${seed}:${date}`) % 100) / 100 <
					perDay - Math.floor(perDay);
				const count = Math.floor(perDay) + (extra ? 1 : 0);
				for (let j = 0; j < count; j++) {
					starts.push({
						date,
						slot: pick(
							SESSION_SLOTS,
							hashString(`slot:${seed}:${date}`) + j * 2,
						),
					});
				}
			}
			return starts;
		};

		lines.forEach((line, lineIndex) => {
			const agent = registered.get(line.account);
			if (!agent) return;
			const projects = projectsOf(line.projects ?? allocated);
			if (line.sessions !== undefined) {
				// Exactly `sessions`, spread over the last four weeks before today,
				// none of it in Other so the count stays exact.
				const recent = days.filter(
					(d) => d >= shiftDays(today, -27) && d < today,
				);
				const perDate = new Map<string, number>();
				for (let i = 0; i < line.sessions; i++) {
					const date = recent[
						Math.floor((i * recent.length) / line.sessions)
					] as string;
					const nth = perDate.get(date) ?? 0;
					perDate.set(date, nth + 1);
					addSession(
						agent,
						date,
						pick(SESSION_SLOTS, lineIndex + nth * 2),
						pick(projects, hashString(`proj:${userKey}:${date}:${nth}`)),
						null,
					);
				}
			} else if (line.perDay !== undefined) {
				const within = line.firstDays
					? days.filter(
							(d) =>
								d <= shiftDays(days[0] as string, line.firstDays as number),
						)
					: days;
				for (const { date, slot } of startsPerDay(
					`${userKey}:${line.account}`,
					line.perDay,
					within,
				)) {
					const roll = hashString(
						`where:${userKey}:${line.account}:${date}:${slot}`,
					);
					const other =
						line.other !== undefined && (roll % 100) / 100 < line.other;
					addSession(
						agent,
						date,
						slot,
						other ? null : pick(projects, roll),
						null,
					);
				}
			}
		});

		for (const bot of bots[userKey] ?? []) {
			const agent = registered.get(bot.account);
			if (!agent) continue;
			const projects = projectsOf(bot.projects);
			for (const { date, slot } of startsPerDay(
				`${userKey}:${bot.name}`,
				bot.perDay,
				days,
			)) {
				addSession(
					agent,
					date,
					slot,
					pick(projects, hashString(`botproj:${userKey}:${bot.name}:${date}`)),
					{ name: bot.name, refs: bot.refs },
				);
			}
		}
	}

	// --- Reports / deliveries / shares -------------------------------------
	// A report's agent sessions, as the live report route selects them: the
	// user's sessions on a project in the report's workspaces that started
	// within its period in the report timezone.
	const sessionsByUser = new Map<string, typeof projectSessions>();
	for (const s of projectSessions) pushTo(sessionsByUser, s.row.userId, s);
	const sessionsInReport = (
		workspaceIds: string[],
		userId: string,
		from: string,
		to: string,
		timezone: string,
	) =>
		(sessionsByUser.get(userId) ?? []).flatMap(({ project, row }) => {
			if (!workspaceIds.includes(project.workspace.id)) return [];
			const date = todayInTimezone(timezone, row.startedAt);
			if (date < from || date > to) return [];
			return [
				{
					project,
					session: {
						id: row.id,
						workspaceId: project.workspace.id,
						projectId: project.id,
						userId: row.userId,
						agent: agentSummaries.get(row.agentId) ?? null,
						product: row.product,
						botName: row.claimedBotName,
						title: row.title,
						date,
						startedAt: row.startedAt.toISOString(),
						endedAt: row.endedAt.toISOString(),
						agentTimeMs: row.agentTimeMs,
						usage: row.usage,
						refs: row.refs,
					},
				},
			];
		});
	// The projects a report covers: those of its entries and its sessions.
	const projectsInReport = (
		items: Array<{ project: ResolvedProject }>,
	): ResolvedProject[] => [
		...new Map(items.map((i) => [i.project.key, i.project])).values(),
	];
	const reportRows: Row[] = [];
	// One immutable content version per seeded report (all at version 1). Each
	// body carries the same system YAML front-matter header the API composes
	// (`buildReportFrontMatter` + body), so a seeded report is self-describing and
	// the reading pane's "Show header" has something to display.
	const contentRows: Row[] = [];
	// Composes a report version's stored content exactly as the API does: the
	// system provenance header (never template-controlled) followed by the body.
	// Seed reports are all version 1 with absolute (non-preset) periods.
	const contentWithHeader = (
		body: string,
		name: string,
		templateId: string,
		filters: ReportFilters,
		timezone: string,
		generatedAt: Date,
		totalMinutes: number,
	): string =>
		buildReportFrontMatter({
			name,
			version: 1,
			templateId,
			period: {
				from: filters.dateRange.from,
				to: filters.dateRange.to,
				preset: null,
			},
			filters: {
				workspaceIds: filters.workspaceIds,
				...(filters.projectIds?.length
					? { projectIds: filters.projectIds }
					: {}),
				...(filters.userIds?.length ? { userIds: filters.userIds } : {}),
				...(filters.tags?.length ? { tags: filters.tags } : {}),
			},
			totalMinutes,
			timezone,
			generatedAt: generatedAt.toISOString(),
		}) + body;
	const addReport = (report: Row, rendered: string, createdAt: Date) => {
		reportRows.push({ ...report, version: 1 });
		contentRows.push({
			id: `${report.id as string}-v1`,
			reportId: report.id,
			version: 1,
			content: rendered,
			note: report.note ?? null,
			filters: report.filters,
			createdAt,
		});
	};
	const deliveryRows: Row[] = [];
	const shareRows: Row[] = [];
	const readBefore = shiftDays(todayInTimezone("UTC", now), -3);

	const addDeliveries = (
		report: { id: string; sender: ResolvedUser },
		recipients: ResolvedUser[],
		createdAt: Date,
		read: boolean,
	) => {
		if (recipients.length === 0) return;
		const batchId = randomUUID();
		for (const r of recipients) {
			deliveryRows.push({
				id: randomUUID(),
				// Seed reports are all version 1, so the delivered version is the
				// deterministic content id addReport minted.
				reportContentId: `${report.id}-v1`,
				senderUserId: report.sender.id,
				recipientUserId: r.id,
				batchId,
				senderName: report.sender.name,
				senderEmail: report.sender.email,
				message: null,
				readAt: read ? new Date(createdAt.getTime() + 3_600_000) : null,
				createdAt,
			});
		}
	};

	// Workspaces a member rolls up into a combined cross-workspace daily report
	// instead of a per-workspace one (see the route loop below).
	const routeWsByUser = new Map<string, Set<string>>();
	for (const route of config.reportRoutes) {
		const set = routeWsByUser.get(route.sender) ?? new Set<string>();
		for (const w of route.workspaces) set.add(w);
		routeWsByUser.set(route.sender, set);
	}

	// Daily, per workspace: one report per member per workspace per working day,
	// sent to that workspace's manager. Scoping to a single workspace keeps the
	// frozen body within what the recipient (a member) is allowed to see.
	for (const user of usersByKey.values()) {
		const byWs =
			entriesByUserWs.get(user.key) ?? new Map<string, EntryRecord[]>();
		for (const ws of workspacesByUser.get(user.key) ?? []) {
			// Covered by a cross-workspace route → reported there, not here.
			if (routeWsByUser.get(user.key)?.has(ws.key)) continue;
			const tmpl = templateFor("daily");
			const manager = managerByWs.get(ws.key);
			const byDate = new Map<string, EntryRecord[]>();
			for (const entry of byWs.get(ws.key) ?? [])
				pushTo(byDate, entry.date, entry);

			for (const [date, entries] of [...byDate.entries()].sort(([a], [b]) =>
				a < b ? -1 : a > b ? 1 : 0,
			)) {
				const sessions = sessionsInReport(
					[ws.id],
					user.id,
					date,
					date,
					ws.timezone,
				);
				const scopedProjects = projectsInReport([...entries, ...sessions]);
				const name =
					ws.language === "ja"
						? `日報 — ${ws.name} — ${date}`
						: `Daily report — ${ws.name} — ${date}`;
				const createdAt = new Date(
					zonedDateTimeToUtc(date, "18:30", ws.timezone),
				);
				const filters: ReportFilters = {
					workspaceIds: [ws.id],
					userIds: [user.id],
					dateRange: { from: date, to: date },
				};
				const context: ReportContextInput = {
					report: { name, note: null },
					user: { name: user.name },
					period: { from: date, to: date, preset: null },
					timezone: ws.timezone,
					locale: ws.language,
					generatedAt: createdAt,
					workspaces: [{ id: ws.id, slug: ws.slug, name: ws.name }],
					projects: scopedProjects.map((p) => ({
						id: p.id,
						slug: p.slug,
						name: p.name,
						workspaceId: ws.id,
					})),
					users: [{ id: user.id, name: user.name }],
					entries: entries.map(toEngineEntry),
					agentSessions: sessions.map((s) => s.session),
				};
				const rendered = await renderReport(tmpl.body, context);
				const totalMinutes = entries.reduce((a, e) => a + e.minutes, 0);
				const content = contentWithHeader(
					rendered,
					name,
					tmpl.id,
					filters,
					ws.timezone,
					createdAt,
					totalMinutes,
				);
				const id = randomUUID();
				addReport(
					{
						id,
						name,
						ownerUserId: user.id,
						templateId: tmpl.id,
						filters,
						note: null,
						totalMinutes,
						snapshotProjectIds: scopedProjects.map((p) => p.id),
						createdAt,
						updatedAt: createdAt,
					},
					content,
					createdAt,
				);
				addDeliveries(
					{ id, sender: user },
					manager && manager.key !== user.key ? [manager] : [],
					createdAt,
					date <= readBefore,
				);
			}
		}
	}

	// Cross-workspace daily: a member who spans several workspaces files one
	// combined daily report covering them all. It may go only to people who are
	// members of every listed workspace, so the frozen body never exposes a
	// workspace the recipient isn't in (the same rule the app's "Send to"
	// enforces). The first workspace anchors the timezone and template language.
	for (const route of config.reportRoutes) {
		const sender = usersByKey.get(route.sender);
		if (!sender) throw new Error(`unknown route sender ${route.sender}`);
		const routeWs = route.workspaces.map((k) => {
			const ws = wsByKey.get(k);
			if (!ws) throw new Error(`unknown route workspace ${k}`);
			return ws;
		});
		const anchor = routeWs[0] as ResolvedWorkspace;
		const tmpl = templateFor("daily");
		const recipients = [...usersByKey.values()].filter(
			(u) =>
				u.key !== sender.key &&
				route.workspaces.every((k) => memberKeysByWs.get(k)?.has(u.key)),
		);
		const byWs =
			entriesByUserWs.get(sender.key) ?? new Map<string, EntryRecord[]>();
		const byDate = new Map<string, EntryRecord[]>();
		for (const k of route.workspaces)
			for (const e of byWs.get(k) ?? []) pushTo(byDate, e.date, e);

		for (const [date, entries] of [...byDate.entries()].sort(([a], [b]) =>
			a < b ? -1 : a > b ? 1 : 0,
		)) {
			const sessions = sessionsInReport(
				routeWs.map((w) => w.id),
				sender.id,
				date,
				date,
				anchor.timezone,
			);
			const scopedProjects = projectsInReport([...entries, ...sessions]);
			const label = routeWs.map((w) => w.name).join(" + ");
			const name =
				anchor.language === "ja"
					? `日報 — ${label} — ${date}`
					: `Daily report — ${label} — ${date}`;
			const createdAt = new Date(
				zonedDateTimeToUtc(date, "18:45", anchor.timezone),
			);
			const filters: ReportFilters = {
				workspaceIds: routeWs.map((w) => w.id),
				userIds: [sender.id],
				dateRange: { from: date, to: date },
			};
			const context: ReportContextInput = {
				report: { name, note: null },
				user: { name: sender.name },
				period: { from: date, to: date, preset: null },
				timezone: anchor.timezone,
				locale: anchor.language,
				generatedAt: createdAt,
				workspaces: routeWs.map((w) => ({
					id: w.id,
					slug: w.slug,
					name: w.name,
				})),
				projects: scopedProjects.map((p) => ({
					id: p.id,
					slug: p.slug,
					name: p.name,
					workspaceId: p.workspace.id,
				})),
				users: [{ id: sender.id, name: sender.name }],
				entries: entries.map(toEngineEntry),
				agentSessions: sessions.map((s) => s.session),
			};
			const rendered = await renderReport(tmpl.body, context);
			const totalMinutes = entries.reduce((a, e) => a + e.minutes, 0);
			const content = contentWithHeader(
				rendered,
				name,
				tmpl.id,
				filters,
				anchor.timezone,
				createdAt,
				totalMinutes,
			);
			const id = randomUUID();
			addReport(
				{
					id,
					name,
					ownerUserId: sender.id,
					templateId: tmpl.id,
					filters,
					note: null,
					totalMinutes,
					snapshotProjectIds: scopedProjects.map((p) => p.id),
					createdAt,
					updatedAt: createdAt,
				},
				content,
				createdAt,
			);
			addDeliveries({ id, sender }, recipients, createdAt, date <= readBefore);
		}
	}

	// Monthly, per workspace, for months that have completed within the window —
	// computed in each workspace's timezone so a month is neither dropped nor
	// created early near a local month boundary.
	const monthsByTz = new Map<
		string,
		Array<{ first: string; last: string; ym: string }>
	>();
	const completedMonthsFor = (timezone: string) => {
		const cached = monthsByTz.get(timezone);
		if (cached) return cached;
		const anchor = todayInTimezone(timezone, now);
		const windowStart = shiftDays(anchor, -(WINDOW_DAYS - 1));
		const [ay = 0, am = 1] = anchor.split("-").map(Number);
		const months: Array<{ first: string; last: string; ym: string }> = [];
		for (let offset = 1; offset <= 2; offset++) {
			const first = new Date(Date.UTC(ay, am - 1 - offset, 1));
			const firstStr = first.toISOString().slice(0, 10);
			const lastStr = lastDayOfMonth(
				first.getUTCFullYear(),
				first.getUTCMonth(),
			);
			if (lastStr <= anchor && lastStr >= windowStart) {
				months.push({
					first: firstStr,
					last: lastStr,
					ym: firstStr.slice(0, 7),
				});
			}
		}
		monthsByTz.set(timezone, months);
		return months;
	};

	for (const user of usersByKey.values()) {
		const byWs =
			entriesByUserWs.get(user.key) ?? new Map<string, EntryRecord[]>();
		for (const ws of workspacesByUser.get(user.key) ?? []) {
			const tmpl = templateFor("monthly");
			for (const month of completedMonthsFor(ws.timezone)) {
				const entries = (byWs.get(ws.key) ?? []).filter(
					(e) => e.date >= month.first && e.date <= month.last,
				);
				if (entries.length === 0) continue;
				const sessions = sessionsInReport(
					[ws.id],
					user.id,
					month.first,
					month.last,
					ws.timezone,
				);
				const scopedProjects = projectsInReport([...entries, ...sessions]);
				const name =
					ws.language === "ja"
						? `月報 — ${ws.name} — ${month.ym}`
						: `Monthly report — ${ws.name} — ${month.ym}`;
				const note =
					ws.language === "ja"
						? "今月の作業実績のまとめです。"
						: "Summary of work delivered this month.";
				const createdAt = new Date(
					zonedDateTimeToUtc(month.last, "18:00", ws.timezone),
				);
				const filters: ReportFilters = {
					workspaceIds: [ws.id],
					userIds: [user.id],
					dateRange: { from: month.first, to: month.last },
				};
				const context: ReportContextInput = {
					report: { name, note },
					user: { name: user.name },
					period: { from: month.first, to: month.last, preset: null },
					timezone: ws.timezone,
					locale: ws.language,
					generatedAt: createdAt,
					workspaces: [{ id: ws.id, slug: ws.slug, name: ws.name }],
					projects: scopedProjects.map((p) => ({
						id: p.id,
						slug: p.slug,
						name: p.name,
						workspaceId: ws.id,
					})),
					users: [{ id: user.id, name: user.name }],
					entries: entries.map(toEngineEntry),
					agentSessions: sessions.map((s) => s.session),
				};
				const rendered = await renderReport(tmpl.body, context);
				const totalMinutes = entries.reduce((a, e) => a + e.minutes, 0);
				const content = contentWithHeader(
					rendered,
					name,
					tmpl.id,
					filters,
					ws.timezone,
					createdAt,
					totalMinutes,
				);
				const id = randomUUID();
				addReport(
					{
						id,
						name,
						ownerUserId: user.id,
						templateId: tmpl.id,
						filters,
						note,
						totalMinutes,
						snapshotProjectIds: scopedProjects.map((p) => p.id),
						createdAt,
						updatedAt: createdAt,
					},
					content,
					createdAt,
				);
				const manager = managerByWs.get(ws.key);
				addDeliveries(
					{ id, sender: user },
					manager && manager.key !== user.key ? [manager] : [],
					createdAt,
					true,
				);
				if (ws.client) {
					const token = generateShareToken();
					const viewCount = (shareRows.length % 5) + 1;
					shareRows.push({
						id: randomUUID(),
						// The share references the report's only (version 1) content row
						// minted by addReport; the owner is the one who published it.
						reportContentId: `${id}-v1`,
						createdByUserId: user.id,
						token,
						passcodeHash: null,
						expiresAt: null,
						revokedAt: null,
						viewCount,
						lastViewedAt: new Date(createdAt.getTime() + 86_400_000),
						createdAt,
					});
				}
			}
		}
	}

	const tables: SeededTable[] = [
		{ table: "user", rows: userRows },
		{ table: "account", rows: accountRows },
		{ table: "workspaces", rows: workspaceRows },
		{ table: "workspaceMembers", rows: memberRows },
		{ table: "projects", rows: projectRows },
		{ table: "projectMembers", rows: projectMemberRows },
		{ table: "workEntries", rows: entryRows },
		{ table: "reportTemplates", rows: templateRows },
		{ table: "instanceSettings", rows: instanceRows },
		{ table: "reports", rows: reportRows },
		{ table: "reportContent", rows: contentRows },
		{ table: "reportShares", rows: shareRows },
		{ table: "reportDeliveries", rows: deliveryRows },
		{ table: "githubRepoMappings", rows: repoMappingRows },
		{ table: "githubItems", rows: githubItemRows },
		{ table: "workEntryGithubLinks", rows: workEntryGithubLinkRows },
		{ table: "userIngestTokens", rows: ingestTokenRows },
		{ table: "aiAgents", rows: aiAgentRows },
		{ table: "agentSessions", rows: agentSessionRows },
		// After both parents (workEntries, agentSessions): the join's FKs are
		// enforced at insert time.
		{ table: "workEntryAgentEntries", rows: workEntryAgentEntryRows },
	];

	return {
		tables,
		credentials,
		summary: Object.fromEntries(tables.map((t) => [t.table, t.rows.length])),
	};
}

export type { SeedConfig };
