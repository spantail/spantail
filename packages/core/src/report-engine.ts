import { Liquid } from "liquidjs";

import type { AgentSessionModelUsage } from "./agent-session";
import {
	type AgentSessionProduct,
	type AiAgentSummary,
	aiAgentDisplayName,
} from "./ai-agent";
import { todayInTimezone } from "./common";
import { formatDay, type YearMode } from "./datetime-format";
import { formatDuration } from "./duration";
import type { DateRangePreset } from "./report";
import { formatPeriodLabel } from "./report-period";

export interface ReportContextInput {
	report: { name: string; note: string | null };
	// The running user (report author). Available to name/note Liquid as `user`.
	user: { name: string };
	period: { from: string; to: string; preset: DateRangePreset | null };
	// The timezone the report is rendered in: the running user's timezone. Used
	// for the generation date and as template context (entries are pre-bucketed
	// by their stored local date, so grouping itself needs no timezone).
	timezone: string;
	// The locale the report is rendered in (from the request), driving the
	// `format_date` filter's weekday/month names and year formatting. Baked into
	// the frozen content at render time, like `generatedAt`.
	locale: string;
	generatedAt: Date;
	workspaces: Array<{
		id: string;
		slug: string;
		name: string;
	}>;
	projects: Array<{
		id: string;
		slug: string;
		name: string;
		workspaceId: string;
	}>;
	users: Array<{ id: string; name: string }>;
	entries: Array<{
		id: string;
		workspaceId: string;
		projectId: string | null;
		userId: string;
		entryDate: string;
		durationMinutes: number;
		description: string;
		note: string | null;
		tags: string[];
	}>;
	// Agent sessions in the report's workspaces. `date` is the local date of
	// `startedAt` in the report timezone, derived by the caller (sessions store
	// no date). A quantity the agent did not report is null, never 0.
	agentSessions: Array<{
		id: string;
		workspaceId: string;
		projectId: string | null;
		userId: string | null;
		agent: AiAgentSummary | null;
		product: AgentSessionProduct;
		botName: string | null;
		title: string | null;
		date: string;
		startedAt: string;
		endedAt: string | null;
		agentTimeMs: number | null;
		usage: AgentSessionModelUsage[] | null;
		refs: string[] | null;
	}>;
}

type ContextEntry = {
	id: string;
	workspace_id: string;
	workspace_name: string;
	project_id: string;
	project_name: string;
	user_id: string;
	user_name: string;
	entry_date: string;
	duration_minutes: number;
	description: string;
	note: string | null;
	tags: string[];
};

type EntryGroup = {
	key: string;
	name?: string;
	entries: ContextEntry[];
	total_minutes: number;
};

type ContextAgentSession = {
	id: string;
	workspace_id: string;
	workspace_name: string;
	project_id: string;
	project_name: string;
	user_id: string;
	user_name: string;
	agent_id: string;
	agent_name: string;
	product: AgentSessionProduct;
	bot_name: string | null;
	title: string | null;
	date: string;
	started_at: string;
	ended_at: string | null;
	// Null when the agent did not report it: unknown, never 0.
	agent_time_ms: number | null;
	agent_time_minutes: number | null;
	input_tokens: number | null;
	output_tokens: number | null;
	cache_read_tokens: number | null;
	cache_creation_tokens: number | null;
	models: string[];
	refs: string[];
};

// One agent's tokens over a group of sessions: summed over the sessions that
// reported them (null when none did), with how many did not.
type AgentTokens = {
	agent_id: string;
	agent_name: string;
	product: AgentSessionProduct;
	session_count: number;
	input_tokens: number | null;
	output_tokens: number | null;
	unknown_tokens_count: number;
};

// Sessions grouped by a key. Agent time sums the sessions that reported it
// (null when none did); `unknown_agent_time_count` counts those that did not.
// Tokens are only per agent (`tokens_by_agent`): never added up across agents.
type AgentSessionGroup = {
	key: string;
	name: string;
	sessions: ContextAgentSession[];
	session_count: number;
	agent_time_minutes: number | null;
	unknown_agent_time_count: number;
	tokens_by_agent: AgentTokens[];
};

// One agent's group also carries its tokens at the top level.
type AgentGroup = AgentSessionGroup &
	Omit<AgentTokens, "agent_id" | "agent_name" | "session_count">;

const DISABLED_TAGS = ["include", "render", "layout", "block"];

function createEngine(): Liquid {
	const engine = new Liquid({
		// Templates are untrusted user input.
		ownPropertyOnly: true,
		strictFilters: true,
		strictVariables: false,
		parseLimit: 1e5,
		renderLimit: 1000,
		memoryLimit: 1e7,
		// HTML-escape every interpolated value. Entry/tag/note text is untrusted
		// (see docs/security.md §1); without this a value like `x\n<!--` opens a
		// block-level HTML construct that swallows the rest of the rendered report
		// (#173). Escaping only touches `< > & " '`, so most authored Markdown
		// (bold, headings, lists, `[text](url)` links) in template output still
		// renders; angle-bracket autolinks (`<https://…>`) and inline HTML do not,
		// which is acceptable — raw HTML is dropped by the renderers regardless.
		outputEscape: "escape",
	});
	for (const tag of DISABLED_TAGS) {
		engine.registerTag(tag, {
			parse() {
				throw new Error(`tag "${tag}" is disabled`);
			},
			render() {},
		});
	}
	engine.registerFilter("format_duration", (value: unknown) =>
		formatDuration(Number(value) || 0),
	);
	// Formats a `YYYY-MM-DD` (ISO timestamps reduce to their date part) as a
	// localized date with a weekday, e.g. `Mon, Jun 1` / `6月1日(月)`. The locale
	// and the year reference (`generated_date`) come from the render context. The
	// optional argument controls the year: `'year'` always shows it, `'no-year'`
	// never does, and the default omits it in the generation year. Non-date input
	// passes through unchanged.
	engine.registerFilter(
		"format_date",
		function (
			this: { context: { getSync(paths: PropertyKey[]): unknown } },
			value: unknown,
			mode?: unknown,
		) {
			const raw = String(value ?? "");
			const date = raw.slice(0, 10);
			// Non-date input is returned unchanged (not truncated to 10 chars).
			if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return raw;
			const locale = String(this.context.getSync(["locale"]) ?? "en");
			const now = String(this.context.getSync(["generated_date"]) ?? "");
			const year: YearMode =
				mode === "year" ? "always" : mode === "no-year" ? "never" : "auto";
			return formatDay(date, locale, { now: now || undefined, year });
		},
	);
	engine.registerFilter("sum", (items: unknown, prop?: string) => {
		if (!Array.isArray(items)) return 0;
		return items.reduce((acc: number, item) => {
			const raw = prop ? (item as Record<string, unknown>)?.[prop] : item;
			return acc + (Number(raw) || 0);
		}, 0);
	});
	engine.registerFilter("group_by", (items: unknown, prop: string) => {
		if (!Array.isArray(items)) return [];
		const groups = new Map<string, { key: string; items: unknown[] }>();
		for (const item of items) {
			const key = String((item as Record<string, unknown>)?.[prop] ?? "");
			const group = groups.get(key) ?? { key, items: [] };
			group.items.push(item);
			groups.set(key, group);
		}
		return [...groups.values()];
	});
	return engine;
}

// Created lazily: a module-level instance would be an import side effect
// that drags liquidjs into bundles that never render reports (the SPA).
let engine: Liquid | undefined;

function groupEntries(
	entries: ContextEntry[],
	keyOf: (entry: ContextEntry) => string,
	nameOf?: (entry: ContextEntry) => string,
): EntryGroup[] {
	const groups = new Map<string, EntryGroup>();
	for (const entry of entries) {
		const key = keyOf(entry);
		let group = groups.get(key);
		if (!group) {
			group = { key, entries: [], total_minutes: 0 };
			if (nameOf) group.name = nameOf(entry);
			groups.set(key, group);
		}
		group.entries.push(entry);
		group.total_minutes += entry.duration_minutes;
	}
	return [...groups.values()];
}

// Whole minutes, rounded once: sums run on milliseconds so sub-minute
// sessions are not rounded away before they are added up.
const minutesOf = (ms: number | null): number | null =>
	ms === null ? null : Math.round(ms / 60_000);

const sumKnown = (values: Array<number | null>): number | null =>
	values.some((v) => v !== null)
		? values.reduce<number>((acc, v) => acc + (v ?? 0), 0)
		: null;

function agentTokens(sessions: ContextAgentSession[]): AgentTokens[] {
	const byAgent = new Map<string, ContextAgentSession[]>();
	for (const session of sessions) {
		const own = byAgent.get(session.agent_id);
		if (own) own.push(session);
		else byAgent.set(session.agent_id, [session]);
	}
	return [...byAgent.values()]
		.map((own) => {
			const first = own[0] as ContextAgentSession;
			return {
				agent_id: first.agent_id,
				agent_name: first.agent_name,
				product: first.product,
				session_count: own.length,
				input_tokens: sumKnown(own.map((x) => x.input_tokens)),
				output_tokens: sumKnown(own.map((x) => x.output_tokens)),
				unknown_tokens_count: own.filter((x) => x.input_tokens === null).length,
			};
		})
		.sort((a, b) => a.agent_name.localeCompare(b.agent_name));
}

/** Groups sessions by `keyOf` (skipping those it returns null for), by name. */
function groupSessions(
	sessions: ContextAgentSession[],
	keyOf: (session: ContextAgentSession) => string | null,
	nameOf: (session: ContextAgentSession) => string,
): AgentSessionGroup[] {
	const groups = new Map<string, ContextAgentSession[]>();
	for (const session of sessions) {
		const key = keyOf(session);
		if (key === null) continue;
		const own = groups.get(key);
		if (own) own.push(session);
		else groups.set(key, [session]);
	}
	return [...groups.entries()]
		.map(([key, own]) => ({
			key,
			name: nameOf(own[0] as ContextAgentSession),
			sessions: own,
			session_count: own.length,
			agent_time_minutes: minutesOf(sumKnown(own.map((x) => x.agent_time_ms))),
			unknown_agent_time_count: own.filter((x) => x.agent_time_minutes === null)
				.length,
			tokens_by_agent: agentTokens(own),
		}))
		.sort((a, b) => a.name.localeCompare(b.name));
}

function groupByAgent(sessions: ContextAgentSession[]): AgentGroup[] {
	return groupSessions(
		sessions,
		(s) => s.agent_id,
		(s) => s.agent_name,
	).map((group) => {
		const [tokens] = group.tokens_by_agent as [AgentTokens];
		return {
			...group,
			product: tokens.product,
			input_tokens: tokens.input_tokens,
			output_tokens: tokens.output_tokens,
			unknown_tokens_count: tokens.unknown_tokens_count,
		};
	});
}

const sumUsage = (
	usage: AgentSessionModelUsage[] | null,
	bucket: Exclude<keyof AgentSessionModelUsage, "model">,
): number | null =>
	usage ? usage.reduce((acc, model) => acc + model[bucket], 0) : null;

export function buildReportContext(
	input: ReportContextInput,
): Record<string, unknown> {
	const workspaceNames = new Map(input.workspaces.map((w) => [w.id, w.name]));
	const projectNames = new Map(input.projects.map((p) => [p.id, p.name]));
	const userNames = new Map(input.users.map((u) => [u.id, u.name]));
	const named = (map: Map<string, string>, id: string) =>
		map.get(id) ?? "(unknown)";

	const entries: ContextEntry[] = input.entries.map((entry) => ({
		id: entry.id,
		workspace_id: entry.workspaceId,
		workspace_name: named(workspaceNames, entry.workspaceId),
		// Entries whose project was deleted have a null projectId; group them
		// together under a stable empty key with a clear placeholder name.
		project_id: entry.projectId ?? "",
		project_name: entry.projectId
			? named(projectNames, entry.projectId)
			: "(no project)",
		user_id: entry.userId,
		user_name: named(userNames, entry.userId),
		entry_date: entry.entryDate,
		duration_minutes: entry.durationMinutes,
		description: entry.description,
		note: entry.note,
		tags: entry.tags,
	}));

	const byName = (a: EntryGroup, b: EntryGroup) =>
		(a.name ?? "").localeCompare(b.name ?? "");
	const byDate = groupEntries(entries, (e) => e.entry_date).sort((a, b) =>
		a.key.localeCompare(b.key),
	);
	const byProject = groupEntries(
		entries,
		(e) => e.project_id,
		(e) => e.project_name,
	).sort(byName);
	const byUser = groupEntries(
		entries,
		(e) => e.user_id,
		(e) => e.user_name,
	).sort(byName);

	const minutes = entries.reduce((acc, e) => acc + e.duration_minutes, 0);

	const agentSessions: ContextAgentSession[] = input.agentSessions.map(
		(session) => ({
			id: session.id,
			workspace_id: session.workspaceId,
			workspace_name: named(workspaceNames, session.workspaceId),
			project_id: session.projectId ?? "",
			project_name: session.projectId
				? named(projectNames, session.projectId)
				: "(no project)",
			user_id: session.userId ?? "",
			user_name: session.userId
				? named(userNames, session.userId)
				: "(unknown)",
			// A session not yet tied to an agent goes under its product's
			// unknown agent.
			agent_id: session.agent?.id ?? `unknown:${session.product}`,
			agent_name: aiAgentDisplayName(
				session.agent ?? {
					id: "",
					product: session.product,
					kind: "unknown",
					name: null,
					ordinal: null,
				},
			),
			product: session.product,
			bot_name: session.botName,
			title: session.title,
			date: session.date,
			started_at: session.startedAt,
			ended_at: session.endedAt,
			agent_time_ms: session.agentTimeMs,
			agent_time_minutes: minutesOf(session.agentTimeMs),
			input_tokens: sumUsage(session.usage, "inputTokens"),
			output_tokens: sumUsage(session.usage, "outputTokens"),
			cache_read_tokens: sumUsage(session.usage, "cacheReadTokens"),
			cache_creation_tokens: sumUsage(session.usage, "cacheCreationTokens"),
			models: (session.usage ?? []).map((u) => u.model),
			refs: session.refs ?? [],
		}),
	);

	return {
		report: { name: input.report.name, note: input.report.note },
		user: { name: input.user.name },
		// `label` is the compact period label (e.g. `2026-06`) used by the default
		// template's name Liquid; from/to/preset pass through unchanged.
		period: {
			...input.period,
			label: formatPeriodLabel({
				from: input.period.from,
				to: input.period.to,
			}),
		},
		timezone: input.timezone,
		locale: input.locale,
		generated_at: input.generatedAt.toISOString(),
		// Local date of generation in the report timezone; the UTC date of
		// generated_at can lag a day behind for ahead-of-UTC workspaces.
		generated_date: todayInTimezone(input.timezone, input.generatedAt),
		workspaces: input.workspaces.map((w) => ({
			id: w.id,
			slug: w.slug,
			name: w.name,
		})),
		projects: input.projects.map((p) => ({
			id: p.id,
			slug: p.slug,
			name: p.name,
			workspace_id: p.workspaceId,
		})),
		users: input.users.map((u) => ({ id: u.id, name: u.name })),
		entries,
		agent_sessions: agentSessions,
		groups: { by_date: byDate, by_project: byProject, by_user: byUser },
		agent_groups: {
			by_agent: groupByAgent(agentSessions),
			// By day, oldest first.
			by_date: groupSessions(
				agentSessions,
				(s) => s.date,
				(s) => s.date,
			),
			by_project: groupSessions(
				agentSessions,
				(s) => s.project_id,
				(s) => s.project_name,
			),
			by_user: groupSessions(
				agentSessions,
				(s) => s.user_id,
				(s) => s.user_name,
			),
			// A bot is its user and the name it claimed.
			by_bot: groupSessions(
				agentSessions,
				(s) => (s.bot_name ? `${s.user_id}:${s.bot_name}` : null),
				(s) => s.bot_name ?? "",
			),
		},
		totals: {
			minutes,
			hours: Math.round((minutes / 60) * 100) / 100,
			entries: entries.length,
			// Work totals above stay human-only. No token total: tokens are per
			// agent (agent_groups).
			agents: {
				sessions: agentSessions.length,
				agent_time_minutes: minutesOf(
					sumKnown(agentSessions.map((x) => x.agent_time_ms)),
				),
				unknown_agent_time_count: agentSessions.filter(
					(x) => x.agent_time_minutes === null,
				).length,
				unknown_tokens_count: agentSessions.filter(
					(x) => x.input_tokens === null,
				).length,
			},
		},
	};
}

/** Renders an untrusted Liquid template to Markdown. Throws on template errors. */
export async function renderReport(
	templateBody: string,
	input: ReportContextInput,
): Promise<string> {
	engine ??= createEngine();
	return engine.parseAndRender(templateBody, buildReportContext(input));
}
