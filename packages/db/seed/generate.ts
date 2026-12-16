import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
	type AgentProviderAccountFacts,
	type AgentSessionProduct,
	type AiAgentSummary,
	aiAgentAccount,
	aiAgentAccountKey,
	buildReportFrontMatter,
	formatDateRange,
	formatDay,
	generateShareToken,
	lastDayOfMonth,
	type ReactionEmoji,
	type ReportContextInput,
	type ReportFilters,
	renderReport,
	shiftDays,
	todayInTimezone,
	type WorkEntrySource,
	zonedDateTimeToUtc,
} from "@spantail/core";
import { OAUTH_APP_REFERENCE } from "@spantail/db";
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
	type TaskConfig,
	WEEKDAYS,
} from "./schema";
import { fillText, pullAt, type Step, tellStories } from "./stories";

const WINDOW_DAYS = 61;

/** When a day's reports are filed, in the author's timezone. */
const DAILY_AT = "18:45";

const REACTIONS: ReactionEmoji[] = ["+1", "heart", "hooray", "rocket", "+1"];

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
	timezone: string;
}
interface ResolvedWorkspace {
	id: string;
	key: string;
	slug: string;
	name: string;
	language: Language;
	client: boolean;
}
interface ResolvedProject {
	id: string;
	key: string;
	slug: string;
	name: string;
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
	note: string | null;
	tags: string[];
	/** Its place in the task it belongs to; null for routine work. */
	step: Step | null;
	/** When the work started, shown or not. */
	start: number;
	endedAt: Date | null;
	createdAt: Date;
	namesItems: boolean;
}
/** One entry before the day is laid out. */
interface Piece {
	date: string;
	project: ResolvedProject;
	minutes: number;
	routine: { did: string; tag: string } | null;
	step: Step | null;
}
interface TaskDay {
	date: string;
	step: Step;
	project: ResolvedProject;
}
/** The GitHub numbers of a task's issue and pull requests. */
interface TaskItems {
	repo: string;
	issue: number;
	pulls: number[];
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

/**
 * A deterministic pseudo-random number for `s`. Unlike the raw hash, its low
 * bits do not follow from one date or name to the next, so `% n` is fair.
 */
function roll(s: string): number {
	let h = hashString(s);
	h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
	h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
	return (h ^ (h >>> 16)) >>> 0;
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
const MINUTE_FACTORS = [0.65, 0.8, 0.95, 1.05, 1.2, 1.35];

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
		model: "claude-haiku-5-5",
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

function weekdayOf(date: string): (typeof WEEKDAYS)[number] {
	const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
	return pick([...WEEKDAYS], dow - 1);
}

/**
 * The order the app gives a report's entries in (`listWorkEntriesForReport`):
 * oldest day first, within a day by when the work ended with untimed entries
 * last, then by creation time and id.
 */
export function compareReportEntries(
	a: Pick<EntryRecord, "id" | "date" | "endedAt" | "createdAt">,
	b: Pick<EntryRecord, "id" | "date" | "endedAt" | "createdAt">,
): number {
	const endOf = (e: typeof a) => e.endedAt?.getTime() ?? Number.MAX_VALUE;
	return (
		(a.date < b.date ? -1 : a.date > b.date ? 1 : 0) ||
		endOf(a) - endOf(b) ||
		a.createdAt.getTime() - b.createdAt.getTime() ||
		(a.id < b.id ? -1 : 1)
	);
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
		note: e.note,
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
	// source of truth for whether a seeded user, workspace or project has an
	// avatar, logo or icon.
	const r2Dir = seedR2Dir(datasetName);
	// Its content makes the URL's version, so a swapped file is not served from
	// a browser's cache.
	const assetVersion = (key: string): string | null => {
		const path = join(r2Dir, key);
		if (!existsSync(path)) return null;
		return createHash("sha256")
			.update(readFileSync(path))
			.digest("hex")
			.slice(0, 16);
	};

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
			language: w.language,
			client: w.client,
		};
		wsByKey.set(w.key, ws);
		const logo = assetVersion(`workspaces/${ws.id}/logo`);
		workspaceRows.push({
			id: ws.id,
			slug: ws.slug,
			name: ws.name,
			accentColor: w.accentColor,
			// The full app-relative URL the client uses as the logo <img> src.
			logoUrl: logo ? `/api/v2/workspaces/${ws.id}/logo?v=${logo}` : null,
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
			timezone: u.timezone,
		};
		usersByKey.set(u.key, user);
		userRows.push({
			id,
			name: u.name,
			email: u.email,
			emailVerified: true,
			// A bare version, not a URL, means "has an R2 avatar"; the app then
			// serves it from `avatars/<id>`.
			image: assetVersion(`avatars/${id}`),
			isAdmin: u.isAdmin,
			canManageTemplates: u.canManageTemplates,
			timezone: u.timezone,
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

	// --- Projects -----------------------------------------------------------
	const projByKey = new Map<string, ResolvedProject>();
	const projectRows: Row[] = [];
	for (const p of config.projects) {
		const ws = wsByKey.get(p.workspace);
		if (!ws) throw new Error(`unknown workspace for project ${p.key}`);
		const proj: ResolvedProject = {
			// Stable, so a project's icon can be committed under its id.
			id: deterministicId(`${datasetName}:project:${p.key}`),
			key: p.key,
			slug: p.slug,
			name: p.name,
			workspace: ws,
		};
		projByKey.set(p.key, proj);
		const icon = assetVersion(`projects/${proj.id}/icon`);
		projectRows.push({
			id: proj.id,
			workspaceId: ws.id,
			slug: p.slug,
			name: p.name,
			description: p.description ?? null,
			hue: p.hue,
			iconUrl: icon ? `/api/v2/projects/${proj.id}/icon?v=${icon}` : null,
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
	// A member's entries are dated in their own timezone. Each one is a step of
	// the task they are on in that project (see stories.ts), or the weekday's
	// routine.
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
	const workEntryGithubLinkRows: Row[] = [];
	const entriesByUser = new Map<string, EntryRecord[]>();
	// Each task's dated steps, for its GitHub items and its bots' sessions.
	const taskDays = new Map<TaskConfig, TaskDay[]>();

	for (const user of usersByKey.values()) {
		const lines = config.workPatterns.allocations[user.key] ?? [];
		const days = weekdaysFor(user.timezone);
		// A whole day off (~1 weekday in 18), but never one of the last two: the
		// first screen always shows current work.
		const worked = days.filter(
			(date, i) =>
				i >= days.length - 2 ||
				hashString(`off:${user.key}:${date}`) % 18 !== 0,
		);

		// Split each line's days into entries, and tell its tasks over them.
		const piecesByDate = new Map<string, Piece[]>();
		for (const line of lines) {
			const project = projByKey.get(line.project);
			if (!project) throw new Error(`unknown project ${line.project}`);
			const pieces: Piece[] = [];
			for (const date of worked) {
				// Non-daily lines (internal / help work) only land on some days.
				if (!cadenceActive(line.cadence, user.key, date, project.key)) continue;
				const seed = `${user.key}:${date}:${project.key}`;
				const total = line.minutes * pick(MINUTE_FACTORS, roll(`min:${seed}`));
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
					(_, i) => 2 + (roll(`w:${seed}:${i}`) % 3),
				);
				const weightSum = weights.reduce((a, b) => a + b, 0);
				const routine = line.routine?.[weekdayOf(date)] ?? [];
				weights.forEach((weight, i) => {
					pieces.push({
						date,
						project,
						minutes: roundMinutes((total * weight) / weightSum),
						routine: i === 0 ? null : (routine[i - 1] ?? null),
						step: null,
					});
				});
			}
			const onTask = pieces.filter((piece) => !piece.routine);
			const steps = tellStories(
				(config.tasks[project.key] ?? []).filter((t) => t.by === user.key),
				config.phases,
				onTask.length,
			);
			onTask.forEach((piece, i) => {
				const step = steps[i] as Step;
				piece.step = step;
				pushTo(taskDays, step.task, { date: piece.date, step, project });
			});
			for (const piece of pieces) pushTo(piecesByDate, piece.date, piece);
		}

		// Lay each day out back to back from 09:00, routine first, with a break at
		// noon. Everyone's sessions follow this clock; only `clocked` members'
		// entries show it, and never a time still to come.
		const clocked = config.workPatterns.clocked.includes(user.key);
		const records: EntryRecord[] = [];
		for (const [date, unordered] of [...piecesByDate].sort(([a], [b]) =>
			a < b ? -1 : 1,
		)) {
			const pieces = [
				...unordered.filter((p) => p.routine),
				...unordered.filter((p) => !p.routine),
			];
			let clock = Date.parse(zonedDateTimeToUtc(date, "09:00", user.timezone));
			const noon = Date.parse(zonedDateTimeToUtc(date, "12:00", user.timezone));
			const logged = Math.min(
				Date.parse(zonedDateTimeToUtc(date, "18:00", user.timezone)),
				now.getTime() - pieces.length * 60_000,
			);
			let hadBreak = false;
			pieces.forEach((piece, i) => {
				if (!hadBreak && clock >= noon) {
					clock += 3_600_000;
					hadBreak = true;
				}
				const start = clock;
				clock += piece.minutes * 60_000;
				const showTimes = clocked && clock <= now.getTime();
				const seed = `${user.key}:${date}:${piece.project.key}:${i}`;
				const { step, routine, project } = piece;
				const description = step?.did ?? routine?.did;
				if (!description)
					throw new Error(`${user.key} has an entry with nothing to say`);
				const record: EntryRecord = {
					id: randomUUID(),
					user,
					workspace: project.workspace,
					project,
					date,
					minutes: piece.minutes,
					description,
					note: step?.note ?? null,
					tags: step?.tags ?? (routine ? [routine.tag] : []),
					step,
					start,
					endedAt: showTimes ? new Date(clock) : null,
					createdAt: new Date(logged + i * 60_000),
					// About half of the entries on a task name its issue or pull
					// request; the current one always does.
					namesItems:
						step !== null &&
						(date === days.at(-1) || roll(`gh:${seed}`) % 2 === 0),
				};
				records.push(record);
				entryRows.push({
					id: record.id,
					workspaceId: project.workspace.id,
					projectId: project.id,
					userId: user.id,
					entryDate: date,
					durationMinutes: piece.minutes,
					startedAt: showTimes ? new Date(start) : null,
					endedAt: record.endedAt,
					description,
					note: record.note,
					tags: record.tags,
					source: pick(SOURCE_POOL, roll(`src:${seed}`)),
					createdAt: record.createdAt,
					updatedAt: record.createdAt,
				});
			});
		}
		entriesByUser.set(user.key, records);
	}

	// --- Instance settings (singleton), GitHub App, OAuth apps ---------------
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
	const { githubApp, oauthApps } = config.instance;
	// Not ciphertext: nothing can be decrypted, so nothing can be signed.
	const placeholderKey = "demo-placeholder-not-a-key";
	const githubAppRows: Row[] = githubApp
		? [
				{
					id: "singleton",
					appId: 1,
					slug: githubApp.slug,
					ownerLogin: githubApp.owner,
					clientId: "demo-placeholder-client-id",
					privateKeyEnc: placeholderKey,
					webhookSecretEnc: placeholderKey,
					clientSecretEnc: placeholderKey,
					createdAt: baseCreatedAt,
					updatedAt: baseCreatedAt,
				},
			]
		: [];
	const oauthClientRows: Row[] = [];
	const oauthConsentRows: Row[] = [];
	oauthApps.forEach((app, i) => {
		const clientId =
			app.kind === "mcp"
				? app.clientId
				: deterministicId(`${datasetName}:oauth-app:${app.name}`);
		const createdAt = new Date(baseCreatedAt.getTime() + i * 86_400_000);
		// Like a registered app, with refresh tokens allowed.
		const scopes = JSON.stringify([...app.scopes, "offline_access"]);
		oauthClientRows.push({
			id: randomUUID(),
			clientId,
			clientDiscoveryId: app.kind === "mcp" ? app.clientId : null,
			scopes,
			name: app.name,
			redirectUris: JSON.stringify(
				app.kind === "server" ? [app.redirectUri] : [],
			),
			tokenEndpointAuthMethod:
				app.kind === "server" ? "client_secret_basic" : "none",
			grantTypes: JSON.stringify([
				app.kind === "script"
					? "urn:ietf:params:oauth:grant-type:device_code"
					: "authorization_code",
				"refresh_token",
			]),
			referenceId: app.kind === "mcp" ? null : OAUTH_APP_REFERENCE,
			createdAt,
			updatedAt: createdAt,
		});
		for (const userKey of app.approvedBy) {
			const approvedAt = new Date(createdAt.getTime() + 86_400_000);
			oauthConsentRows.push({
				id: randomUUID(),
				clientId,
				userId: (usersByKey.get(userKey) as ResolvedUser).id,
				scopes,
				access: "all",
				createdAt: approvedAt,
				updatedAt: approvedAt,
				lastUsedAt: new Date(now.getTime() - (i + 1) * 5 * 3_600_000),
			});
		}
	});

	// --- GitHub issues and pull requests -------------------------------------
	// Each task in a project with a `repo` has an issue and its pull requests,
	// numbered across the project in the order they were opened. A finished
	// task's are closed and merged; the current one's issue and last pull
	// request are open.
	const repoMappingRows: Row[] = [];
	const githubItemRows: Row[] = [];
	const itemsByTask = new Map<TaskConfig, TaskItems>();
	for (const p of config.projects) {
		const project = projByKey.get(p.key) as ResolvedProject;
		const repo = p.repo;
		if (!repo) continue;
		repoMappingRows.push({
			id: randomUUID(),
			repoFullName: repo,
			repoId: null,
			projectId: project.id,
			workspaceId: project.workspace.id,
			source: "manual",
			installationId: null,
			createdAt: baseCreatedAt,
		});
		const opened = (config.tasks[p.key] ?? []).flatMap((task) => {
			const days = taskDays.get(task) ?? [];
			if (days.length === 0) return [];
			itemsByTask.set(task, { repo, issue: 0, pulls: [] });
			const last = days.at(-1) as TaskDay;
			return [
				{
					task,
					pull: null,
					title: task.issue as string,
					date: (days[0] as TaskDay).date,
					updated: last.date,
					state: last.step.finishes ? "closed" : "open",
				},
				...task.pulls.flatMap((title, pull) => {
					const on = days.filter((d) => pullAt(task, d.step.progress) === pull);
					if (on.length === 0) return [];
					const merged =
						last.step.finishes || pullAt(task, last.step.progress) !== pull;
					return [
						{
							task,
							pull,
							title,
							date: (on[0] as TaskDay).date,
							updated: (on.at(-1) as TaskDay).date,
							state: merged ? "merged" : "open",
						},
					];
				}),
			];
		});
		let number = 20 + (hashString(`first:${repo}`) % 180);
		for (const item of opened.sort((a, b) =>
			a.date === b.date
				? (a.pull ?? -1) - (b.pull ?? -1)
				: a.date < b.date
					? -1
					: 1,
		)) {
			// Other people open issues in the repository too.
			number += 1 + (roll(`gap:${repo}:${number}`) % 3);
			const items = itemsByTask.get(item.task) as TaskItems;
			if (item.pull === null) items.issue = number;
			else items.pulls[item.pull] = number;
			githubItemRows.push({
				repoFullName: repo,
				number,
				kind: item.pull === null ? "issue" : "pull_request",
				title: item.title,
				state: item.state,
				updatedAt: new Date(
					Math.min(
						Date.parse(zonedDateTimeToUtc(item.updated, "17:30", "UTC")),
						now.getTime(),
					),
				),
			});
		}
	}
	/** The item a task's work is on at a step, of one kind when asked. */
	const itemAt = (
		task: TaskConfig,
		progress: number,
		kind: GithubRefKind = "any",
	): { repo: string; number: number; title: string } | null => {
		const items = itemsByTask.get(task);
		if (!items) return null;
		const pull = pullAt(task, progress);
		if (kind === "issue" || (kind === "any" && pull === null))
			return { ...items, number: items.issue, title: task.issue as string };
		const number = pull === null ? undefined : items.pulls[pull];
		return pull === null || number === undefined
			? null
			: { ...items, number, title: task.pulls[pull] as string };
	};
	/** The issues and pull requests a step's work names: a third name both. */
	const itemsNamed = (
		step: Step,
		seed: string,
	): Array<{ repo: string; number: number }> => {
		const current = itemAt(step.task, step.progress);
		if (!current) return [];
		const issue = itemAt(step.task, step.progress, "issue");
		return issue &&
			issue.number !== current.number &&
			roll(`both:${seed}`) % 3 === 0
			? [issue, current]
			: [current];
	};
	const itemsOfEntry = (entry: EntryRecord) =>
		entry.step && entry.namesItems
			? itemsNamed(
					entry.step,
					`${entry.user.key}:${entry.date}:${entry.description}`,
				)
			: [];
	for (const entries of entriesByUser.values()) {
		for (const entry of entries) {
			for (const { repo, number } of itemsOfEntry(entry)) {
				workEntryGithubLinkRows.push({
					workEntryId: entry.id,
					repoFullName: repo,
					number,
					createdAt: new Date(Math.min(entry.start, now.getTime())),
				});
			}
		}
	}

	// --- Signed-in devices, agents, bots, and their sessions ------------------
	// Sessions as V2 ingest writes them, from each member's `devices`, `agents`
	// and `bots` lines. Agents are registered from the provider account facts a
	// session reports, keyed like ingest (`aiAgentAccountKey`), in line order —
	// so a member's second seat of a product shows as its "2". A member's session
	// runs while they work on one of that day's entries and shares its task; a
	// bot's is on a task someone has open that day. A share lands in Other, sessions from an environment token carry OTel facts only (no
	// title, branch, bot or explicit destination), the unknown agent's carry no
	// tokens, and a few Codex ones lost theirs. Account ids are opaque demo
	// values.
	const ingestTokenRows: Row[] = [];
	let otherCount = 0;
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

	// An API key's work runs on a smaller model than a seat's.
	const modelOf = (agent: AgentLine["agent"]) =>
		agent === "codex-seat"
			? "gpt-5.5-codex"
			: agent === "claude-api-key"
				? "claude-sonnet-5-5"
				: "claude-opus-5-5";
	const SESSION_SLOTS = ["09:40", "11:15", "13:50", "15:30", "17:05"];
	const { devices, agents, bots } = config.workPatterns;
	for (const [userKey, lines] of Object.entries(agents)) {
		const user = usersByKey.get(userKey) as ResolvedUser;
		const { timezone } = user;
		const today = todayInTimezone(timezone, now);
		const days = weekdaysFor(timezone);
		const entriesByDate = new Map<string, EntryRecord[]>();
		for (const entry of entriesByUser.get(userKey) ?? [])
			if (entry.step?.ask) pushTo(entriesByDate, entry.date, entry);
		const windowStart = new Date(
			zonedDateTimeToUtc(days[0] as string, "00:00", timezone),
		);
		const accountId = (label: string) =>
			deterministicId(`seed-account:${userKey}:${label}`);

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
				// A signed-in machine's CLI acts as its user; CI only sends.
				apiTokenHash:
					device.kind === "machine"
						? createHash("sha256").update(randomUUID()).digest("hex")
						: null,
				scopes: device.kind === "machine" ? ["read", "write"] : null,
				access: device.kind === "machine" ? "all" : null,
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

		type Registered = NonNullable<ReturnType<typeof registered.get>>;
		/** What a session is about; nothing but its project for CI. */
		interface SessionStory {
			project: ResolvedProject | null;
			repo: string | null;
			title: string | null;
			branch: string | null;
			refs: Array<{ repo: string; number: number }>;
			bot: string | null;
			entry: EntryRecord | null;
		}
		const dayStart = Date.parse(zonedDateTimeToUtc(today, "09:00", timezone));
		const addSession = (
			agent: Registered,
			startMs: number,
			longest: number,
			story: SessionStory,
		) => {
			const { line, product } = agent;
			const key = `${userKey}:${line.account}:${story.bot}:${new Date(startMs).toISOString()}`;
			const rollFor = (label: string) => roll(`${key}:${label}`);
			/** A number between `min` and `max` for this session. */
			const between = (label: string, min: number, max: number) =>
				min + ((max - min) * (rollFor(label) % 1000)) / 1000;
			let minutes = Math.round(
				Math.min(
					longest,
					between("len", story.bot ? 6 : 14, story.bot ? 28 : 75),
				),
			);
			// Today's sessions are over by now: those planned for later move into
			// the morning so far, if there has been one.
			if (startMs + minutes * 60_000 > now.getTime()) {
				const soFar = (now.getTime() - dayStart) / 60_000;
				if (soFar < 45) return;
				minutes = Math.min(minutes, Math.floor(soFar / 2));
				startMs =
					dayStart + Math.floor(between("today", 0, soFar - minutes)) * 60_000;
			}
			// The device it arrived from: one still signed in at the time.
			const live = line.devices
				.map((name) => tokens.get(name))
				.filter((t) => t && !(t.revokedAt && t.revokedAt.getTime() <= startMs));
			const token = live.length ? pick(live, rollFor("device")) : undefined;
			if (!token) return;
			// The unknown agent's sessions arrive through hooks only: no tokens.
			// A few Codex sessions lost their usage with an OTel export: unknown,
			// never 0.
			const unknownUsage =
				line.agent === "claude-unknown" ||
				(product === "codex" && rollFor("lost") % 12 === 0);
			// Tokens follow from how long the agent worked. Almost all of a coding
			// session's context is read from the cache; Claude Code sends little
			// outside it, Codex reports more as plain input.
			const tokensFor = (label: string, min: number, max: number) =>
				Math.round(minutes * between(label, min, max));
			const usage: SeedModelUsage =
				product === "codex"
					? {
							model: modelOf(line.agent),
							inputTokens: tokensFor("in", 1_800, 4_200),
							outputTokens: tokensFor("out", 350, 800),
							cacheReadTokens: tokensFor("read", 35_000, 80_000),
							cacheCreationTokens: 0,
						}
					: {
							model: modelOf(line.agent),
							inputTokens: tokensFor("in", 150, 600),
							outputTokens: tokensFor("out", 600, 1_300),
							cacheReadTokens: tokensFor("read", 50_000, 120_000),
							cacheCreationTokens: tokensFor("write", 3_500, 8_000),
						};
			const sessionRowId = randomUUID();
			const endMs = startMs + minutes * 60_000;
			const { project, entry } = story;
			const sessionRow = {
				id: sessionRowId,
				userId: user.id,
				product,
				agentId: agent.id,
				ingestTokenId: token.row.id,
				productSessionId: `seed-${agentSessionRows.length}-${key}`,
				workspaceId: project?.workspace.id ?? null,
				projectId: project?.id ?? null,
				destinationSource: !project ? null : story.bot ? "explicit" : "mapping",
				claimedBotName: story.bot,
				repositoryUrl: story.repo ? `https://github.com/${story.repo}` : null,
				title: story.title,
				branches: story.branch ? [story.branch] : null,
				refs: story.refs.length
					? story.refs.map((ref) => `github:${ref.repo}#${ref.number}`)
					: null,
				providerAccount: agent.facts,
				usage: unknownUsage
					? null
					: splitSubagentModel(
							usage,
							// A third of the Claude Code sessions ran a subagent on a
							// smaller model, so the panel's per-model table has a total.
							product === "claude_code" && rollFor("sub") % 3 === 0,
						),
				agentTimeMs: unknownUsage
					? null
					: Math.round(minutes * between("busy", 0.5, 0.9)) * 60_000,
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
			if (entry) {
				workEntryAgentEntryRows.push({
					workEntryId: entry.id,
					agentSessionId: sessionRowId,
					createdAt: new Date(endMs),
				});
			}
		};

		// Titles given so far per task, so no two of its sessions ask for the same
		// thing while there is something else to ask.
		const askedByTask = new Map<TaskConfig, Set<string>>();
		const titleFor = (step: Step): string => {
			const asked = askedByTask.get(step.task) ?? new Set<string>();
			askedByTask.set(step.task, asked);
			const options = [
				step.ask as string,
				...step.task.asks,
				...config.phases.map((phase) =>
					fillText(phase.ask, { topic: step.task.topic }),
				),
			];
			const title = options.find((o) => !asked.has(o)) ?? (step.ask as string);
			asked.add(title);
			return title;
		};
		/** A session a member ran themselves while working on `entry`. */
		const addWorkSession = (agent: Registered, entry: EntryRecord, nth = 0) => {
			const step = entry.step as Step;
			const seed = `${userKey}:${agent.line.account}:${entry.date}:${entry.description}:${nth}`;
			// Two in three were logged as that entry.
			const linked =
				entry.date === days.at(-1) || roll(`link:${seed}`) % 3 !== 0;
			const refs = entry.namesItems
				? itemsOfEntry(entry)
				: linked
					? []
					: itemsNamed(step, seed);
			const room = entry.minutes * 60_000;
			addSession(
				agent,
				entry.start +
					Math.floor(
						(((nth % 3) * room) / 3 + (roll(`at:${seed}`) % (room / 4))) /
							60_000,
					) *
						60_000,
				entry.minutes,
				{
					project: entry.project,
					repo: itemsByTask.get(step.task)?.repo ?? null,
					title: titleFor(step),
					branch: step.task.branch ?? null,
					refs,
					bot: null,
					entry: linked ? entry : null,
				},
			);
		};

		/** The days a line or bot runs on, `perDay` times on average. */
		const runsPerDay = (seed: string, perDay: number, within: string[]) =>
			within.flatMap((date) => {
				const extra =
					(roll(`extra:${seed}:${date}`) % 100) / 100 < perDay % 1 ? 1 : 0;
				return Array.from({ length: Math.floor(perDay) + extra }, (_, nth) => ({
					date,
					nth,
				}));
			});
		/** A start time during the day for a session no entry places. */
		const slotOn = (date: string, seed: string, nth: number) =>
			Date.parse(
				zonedDateTimeToUtc(
					date,
					pick(SESSION_SLOTS, roll(`slot:${seed}:${date}`) + nth * 2),
					timezone,
				),
			) +
			(roll(`minute:${seed}:${date}:${nth}`) % 25) * 60_000;

		for (const line of lines) {
			const agent = registered.get(line.account);
			if (!agent) continue;
			const seed = `${userKey}:${line.account}`;
			const entriesOn = (date: string) =>
				(entriesByDate.get(date) ?? []).filter(
					(e) => !line.projects || line.projects.includes(e.project.key),
				);
			if (line.sessions !== undefined) {
				// Exactly `sessions`, spread over the last four weeks before today,
				// none of it in Other so the count stays exact.
				const recent = days.filter(
					(d) =>
						d >= shiftDays(today, -27) && d < today && entriesOn(d).length > 0,
				);
				for (let i = 0; i < line.sessions; i++) {
					const at = Math.floor((i * recent.length) / line.sessions);
					const nth = i - Math.ceil((at * line.sessions) / recent.length);
					const entries = entriesOn(recent[at] as string);
					addWorkSession(
						agent,
						pick(entries, roll(`first:${seed}:${at}`) + nth),
						nth,
					);
				}
				continue;
			}
			if (line.perDay === undefined) continue;
			const within = line.firstDays
				? days.filter(
						(d) => d <= shiftDays(days[0] as string, line.firstDays as number),
					)
				: days;
			for (const { date, nth } of runsPerDay(seed, line.perDay, within)) {
				const at = roll(`where:${seed}:${date}:${nth}`);
				const elsewhere = {
					branch: null,
					refs: [],
					bot: null,
					entry: null,
				};
				if (line.devices.some((name) => tokens.get(name)?.environment)) {
					// CI: OpenTelemetry facts only, whether or not anyone logged work.
					const project = projByKey.get(
						pick(line.projects ?? [], at),
					) as ResolvedProject;
					addSession(agent, slotOn(date, seed, nth), 20, {
						...elsewhere,
						project,
						repo:
							config.projects.find((p) => p.key === project.key)?.repo ?? null,
						title: null,
					});
				} else if (
					line.other !== undefined &&
					(roll(`other:${seed}:${date}:${nth}`) % 100) / 100 < line.other
				) {
					addSession(agent, slotOn(date, seed, nth), 45, {
						...elsewhere,
						project: null,
						repo: line.otherRepo ?? null,
						title: pick(line.otherTitles ?? [], otherCount++),
						branch: "main",
					});
				} else {
					const entries = entriesOn(date);
					// A day off has no sessions either.
					if (entries.length > 0) addWorkSession(agent, pick(entries, at), nth);
				}
			}
		}

		for (const bot of bots[userKey] ?? []) {
			const agent = registered.get(bot.account);
			if (!agent) continue;
			const seed = `${userKey}:${bot.name}`;
			for (const { date, nth } of runsPerDay(seed, bot.perDay, days)) {
				const open = bot.projects
					.flatMap((key) => config.tasks[key] ?? [])
					.flatMap((task) =>
						(taskDays.get(task) ?? []).filter((d) => d.date === date),
					)
					.filter((d) => itemAt(d.step.task, d.step.progress, bot.refs));
				if (open.length === 0) continue;
				const { step, project } = pick(
					open,
					roll(`task:${seed}:${date}:${nth}`),
				);
				const item = itemAt(step.task, step.progress, bot.refs) as {
					repo: string;
					number: number;
					title: string;
				};
				addSession(agent, slotOn(date, seed, nth), 28, {
					project,
					repo: item.repo,
					title: fillText(pick(bot.titles, roll(`title:${seed}:${date}`)), {
						topic: step.task.topic,
						issue: item.title,
						pull: item.title,
					}),
					branch: step.task.branch ?? null,
					refs: [item],
					bot: bot.name,
					entry: null,
				});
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
	const commentRows: Row[] = [];
	const reactionRows: Row[] = [];
	const { messages } = config;
	const listOf = (language: Language, topics: string[]) =>
		new Intl.ListFormat(language).format(topics);

	/** The task a report's entries spent the most time on. */
	const mainStep = (entries: EntryRecord[]): Step | null => {
		const minutes = new Map<TaskConfig, number>();
		for (const e of entries)
			if (e.step)
				minutes.set(e.step.task, (minutes.get(e.step.task) ?? 0) + e.minutes);
		const [main] = [...minutes].sort(([, a], [, b]) => b - a);
		return entries.findLast((e) => e.step?.task === main?.[0])?.step ?? null;
	};
	/** The closing note: what got done in the period and what carries over. */
	const periodNote = (entries: EntryRecord[], language: Language): string => {
		const steps = entries.flatMap((e) => (e.step ? [e.step] : []));
		const done = new Set(steps.filter((s) => s.finishes).map((s) => s.task));
		const current = new Set(
			steps.filter((s) => !done.has(s.task)).map((s) => s.task),
		);
		return (
			[
				["finished", "done", done],
				["inProgress", "current", current],
			] as const
		)
			.filter(([, , tasks]) => tasks.size > 0)
			.map(([text, key, tasks]) =>
				fillText(messages.notes[text], {
					[key]: listOf(
						language,
						[...tasks].map((task) => task.topic),
					),
				}),
			)
			.join("\n\n");
	};
	const seedOf = (owner: ResolvedUser, to: string) => `${owner.key}:${to}`;
	// Each sender goes through the messages in order, so they do not repeat
	// within a few weeks.
	const sentBy = new Map<string, number>();
	const nextText = (kind: string, sender: ResolvedUser, texts: string[]) => {
		const key = `${kind}:${sender.key}`;
		const at = sentBy.get(key) ?? roll(key);
		sentBy.set(key, at + 1);
		return pick(texts, at);
	};

	/**
	 * Files one report on the owner's own work, as the app would: rendered with
	 * its kind's template in the owner's timezone, sent to `recipients`. One that
	 * would be filed in the future, or has no entries, is not written.
	 */
	const fileReport = async (input: {
		kind: "daily" | "weekly" | "monthly";
		owner: ResolvedUser;
		workspaces: ResolvedWorkspace[];
		from: string;
		to: string;
		/** When it was filed, on the day `to`. */
		at: string;
		period: string;
		recipients: ResolvedUser[];
		read: boolean;
	}): Promise<{ contentId: string; createdAt: Date } | null> => {
		const { kind, owner, workspaces, from, to, recipients } = input;
		const { timezone } = owner;
		const createdAt = new Date(zonedDateTimeToUtc(to, input.at, timezone));
		const workspaceIds = workspaces.map((ws) => ws.id);
		const entries = (entriesByUser.get(owner.key) ?? [])
			.filter(
				(e) =>
					workspaceIds.includes(e.workspace.id) &&
					e.date >= from &&
					e.date <= to,
			)
			.sort(compareReportEntries);
		if (createdAt > now || entries.length === 0) return null;
		const language = (workspaces[0] as ResolvedWorkspace).language;
		const sessions = sessionsInReport(
			workspaceIds,
			owner.id,
			from,
			to,
			timezone,
		);
		const scopedProjects = projectsInReport([...entries, ...sessions]);
		const tmpl = templateFor(kind);
		const name = `${input.period} — ${workspaces.map((ws) => ws.name).join(" + ")}`;
		const note = kind === "daily" ? null : periodNote(entries, language);
		const filters: ReportFilters = {
			workspaceIds,
			userIds: [owner.id],
			dateRange: { from, to },
		};
		const rendered = await renderReport(tmpl.body, {
			report: { name, note },
			user: { name: owner.name },
			period: { from, to, preset: null },
			timezone,
			locale: language,
			generatedAt: createdAt,
			workspaces: workspaces.map(({ id, slug, name }) => ({ id, slug, name })),
			projects: scopedProjects.map((p) => ({
				id: p.id,
				slug: p.slug,
				name: p.name,
				workspaceId: p.workspace.id,
			})),
			users: [{ id: owner.id, name: owner.name }],
			entries: entries.map(toEngineEntry),
			agentSessions: sessions.map((s) => s.session),
		});
		const totalMinutes = entries.reduce((a, e) => a + e.minutes, 0);
		const id = randomUUID();
		addReport(
			{
				id,
				name,
				ownerUserId: owner.id,
				templateId: tmpl.id,
				filters,
				note,
				totalMinutes,
				snapshotProjectIds: scopedProjects.map((p) => p.id),
				createdAt,
				updatedAt: createdAt,
			},
			contentWithHeader(
				rendered,
				name,
				tmpl.id,
				filters,
				timezone,
				createdAt,
				totalMinutes,
			),
			createdAt,
		);
		const contentId = `${id}-v1`;
		if (recipients.length === 0) return { contentId, createdAt };

		const step = mainStep(entries);
		const topic = step ? { topic: step.task.topic } : null;
		// Two daily reports in three come with a message; the latest two, which
		// open the inbox, and the other kinds always do.
		const message =
			topic &&
			(kind !== "daily" ||
				to >= (latestRead.get(owner.key) ?? "") ||
				roll(`msg:${owner.key}:${to}`) % 3 !== 0)
				? fillText(
						nextText(
							`${kind}:${step?.finishes}`,
							owner,
							kind === "daily"
								? messages.daily[step?.finishes ? "finished" : "inProgress"]
								: messages[kind],
						),
						topic,
					)
				: null;
		const batchId = randomUUID();
		const readAt = input.read
			? new Date(createdAt.getTime() + 3_600_000)
			: null;
		for (const r of recipients) {
			deliveryRows.push({
				id: randomUUID(),
				// Seed reports are all version 1, so the delivered version is the
				// deterministic content id addReport minted.
				reportContentId: contentId,
				senderUserId: owner.id,
				recipientUserId: r.id,
				batchId,
				senderName: owner.name,
				senderEmail: owner.email,
				message,
				readAt: readAt && readAt <= now ? readAt : null,
				createdAt,
			});
		}
		if (!readAt || readAt > now) return { contentId, createdAt };

		// What recipients left on it: a reaction on every third report, a comment
		// with an answer on every seventh, and both on the last read one of each
		// sender, so a recent message always shows them.
		const latest = kind === "daily" && latestRead.get(owner.key) === to;
		const react = (by: ResolvedUser, commentId: string | null, at: Date) =>
			reactionRows.push({
				id: randomUUID(),
				reportContentId: contentId,
				commentId,
				userId: by.id,
				userName: by.name,
				emoji: pick(REACTIONS, roll(`emoji:${by.key}:${seedOf(owner, to)}`)),
				createdAt: at,
			});
		for (const r of recipients)
			if (latest || roll(`react:${r.key}:${seedOf(owner, to)}`) % 3 === 0)
				react(r, null, readAt);
		if (
			topic &&
			kind === "daily" &&
			(latest || roll(`comment:${seedOf(owner, to)}`) % 7 === 0)
		) {
			const reader = recipients[0] as ResolvedUser;
			const thread = nextDiscussion(owner);
			const comment = (by: ResolvedUser, body: string, minutes: number) => {
				const at = new Date(readAt.getTime() + minutes * 60_000);
				if (at > now) return null;
				const id = randomUUID();
				commentRows.push({
					id,
					reportContentId: contentId,
					authorUserId: by.id,
					authorName: by.name,
					authorEmail: by.email,
					body: fillText(body, topic),
					createdAt: at,
					updatedAt: at,
				});
				return { id, at };
			};
			comment(reader, thread.comment, 5);
			const reply = comment(owner, thread.reply, 25);
			if (reply) react(reader, reply.id, reply.at);
		}
		return { contentId, createdAt };
	};
	let discussionAt = 0;
	const nextDiscussion = (sender: ResolvedUser) =>
		pick(messages.discussions, hashString(sender.key) + discussionAt++);

	// Each member's last two filed days: the last one is still unread.
	const latestFiled = new Map<string, string>();
	const latestRead = new Map<string, string>();
	for (const user of usersByKey.values()) {
		const filed = [
			...new Set((entriesByUser.get(user.key) ?? []).map((e) => e.date)),
		]
			.filter(
				(date) =>
					Date.parse(zonedDateTimeToUtc(date, DAILY_AT, user.timezone)) <=
					now.getTime(),
			)
			.sort();
		latestFiled.set(user.key, filed.at(-1) ?? "");
		latestRead.set(user.key, filed.at(-2) ?? "");
	}

	// Daily: one report per member per workspace per working day, sent to that
	// workspace's manager — or, for a member with a route, one report across the
	// route's workspaces. That one may go only to people who are members of every
	// listed workspace, so the frozen body never exposes a workspace the
	// recipient isn't in (the same rule the app's "Send to" enforces).
	const othersIn = (workspaces: ResolvedWorkspace[], sender: ResolvedUser) =>
		[...usersByKey.values()].filter(
			(u) =>
				u.key !== sender.key &&
				workspaces.every((ws) => memberKeysByWs.get(ws.key)?.has(u.key)),
		);
	for (const user of usersByKey.values()) {
		const route = config.reportRoutes.find((r) => r.sender === user.key);
		const routed = (route?.workspaces ?? []).map(
			(key) => wsByKey.get(key) as ResolvedWorkspace,
		);
		const scopes = (workspacesByUser.get(user.key) ?? [])
			.filter((ws) => !routed.includes(ws))
			.map((ws) => {
				const manager = managerByWs.get(ws.key);
				return {
					workspaces: [ws],
					recipients: manager && manager.key !== user.key ? [manager] : [],
				};
			});
		if (routed.length > 0)
			scopes.push({ workspaces: routed, recipients: othersIn(routed, user) });
		for (const date of weekdaysFor(user.timezone)) {
			for (const { workspaces, recipients } of scopes) {
				await fileReport({
					kind: "daily",
					owner: user,
					workspaces,
					from: date,
					to: date,
					at: DAILY_AT,
					period: formatDay(date, locale, { weekday: "none", year: "never" }),
					recipients,
					read: date < (latestFiled.get(user.key) ?? ""),
				});
			}
		}
	}

	// Weekly: each workspace's manager reports their own week to the other
	// members on Friday.
	for (const [wsKey, manager] of managerByWs) {
		const ws = wsByKey.get(wsKey) as ResolvedWorkspace;
		const recipients = othersIn([ws], manager);
		if (recipients.length === 0) continue;
		const days = weekdaysFor(manager.timezone);
		for (const monday of days) {
			const friday = shiftDays(monday, 4);
			if (weekdayOf(monday) !== "mon" || friday > (days.at(-1) as string))
				continue;
			await fileReport({
				kind: "weekly",
				owner: manager,
				workspaces: [ws],
				from: monday,
				to: friday,
				at: "18:55",
				period: formatDateRange(monday, friday, locale, { year: "never" }),
				recipients,
				read: true,
			});
		}
	}

	// Monthly, per workspace, for last month and, when the window covers all of
	// it, the month before — in each member's timezone, so a month is neither
	// dropped nor created early near a local month boundary.
	const completedMonthsFor = (timezone: string) => {
		const anchor = todayInTimezone(timezone, now);
		const windowStart = shiftDays(anchor, -(WINDOW_DAYS - 1));
		const [ay = 0, am = 1] = anchor.split("-").map(Number);
		return [1, 2]
			.map((offset) => {
				const first = new Date(Date.UTC(ay, am - 1 - offset, 1));
				return {
					first: first.toISOString().slice(0, 10),
					last: lastDayOfMonth(first.getUTCFullYear(), first.getUTCMonth()),
				};
			})
			.filter((month, i) => i === 0 || month.first >= windowStart);
	};
	for (const user of usersByKey.values()) {
		for (const ws of workspacesByUser.get(user.key) ?? []) {
			const manager = managerByWs.get(ws.key);
			for (const month of completedMonthsFor(user.timezone)) {
				const filed = await fileReport({
					kind: "monthly",
					owner: user,
					workspaces: [ws],
					from: month.first,
					to: month.last,
					at: "19:00",
					period: new Intl.DateTimeFormat(locale, {
						year: "numeric",
						month: "long",
						timeZone: "UTC",
					}).format(new Date(`${month.first}T00:00:00Z`)),
					recipients: manager && manager.key !== user.key ? [manager] : [],
					read: true,
				});
				if (!filed || !ws.client) continue;
				shareRows.push({
					id: randomUUID(),
					// The share references the report's only (version 1) content row;
					// the owner is the one who published it.
					reportContentId: filed.contentId,
					createdByUserId: user.id,
					token: generateShareToken(),
					passcodeHash: null,
					expiresAt: null,
					revokedAt: null,
					viewCount: (shareRows.length % 5) + 1,
					lastViewedAt: new Date(
						Math.min(filed.createdAt.getTime() + 86_400_000, now.getTime()),
					),
					createdAt: filed.createdAt,
				});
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
		{ table: "reportComments", rows: commentRows },
		{ table: "reportReactions", rows: reactionRows },
		{ table: "githubAppConfig", rows: githubAppRows },
		{ table: "oauthClient", rows: oauthClientRows },
		{ table: "oauthConsent", rows: oauthConsentRows },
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
