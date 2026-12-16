import { expect, it } from "vitest";
import type { ReportContextInput } from "./report-engine";
import { buildReportContext, renderReport } from "./report-engine";

// A representative report body (the shipped default template format) used to
// pin the engine's rendered output. The shipped catalog lives in
// @spantail/templates; this fixture keeps the engine test self-contained.
const DEFAULT_BODY = `# {{ report.name }}

**Period:** {{ period.from | format_date: 'year' }}{% if period.to != period.from %} – {{ period.to | format_date: 'year' }}{% endif %} · **Total:** {{ totals.minutes | format_duration }} ({{ totals.entries }} entries)

{% if totals.entries == 0 -%}
_No work entries in this period._

{% else -%}
{% for group in groups.by_project -%}
## {{ group.name }} — {{ group.total_minutes | format_duration }}

{% for entry in group.entries -%}
- {{ entry.description }} ({{ entry.duration_minutes | format_duration }}, {{ entry.user_name }}{% if entry.tags.size > 0 %}, tags: {{ entry.tags | join: ", " }}{% endif %})
{% endfor %}
{% endfor -%}
{% endif -%}
{% if report.note -%}
## Notes

{{ report.note }}

{% endif -%}
---

_Generated {{ generated_date | format_date: 'year' }}_
`;

const seat = {
	id: "a1",
	product: "claude_code" as const,
	kind: "seat" as const,
	name: null,
	ordinal: null,
};
const codex = {
	id: "a2",
	product: "codex" as const,
	kind: "seat" as const,
	name: "Night shift",
	ordinal: null,
};

const fixture: ReportContextInput = {
	report: {
		name: "Team weekly",
		note: "Shipped the report engine.\n\n**Next week:** share links.",
	},
	user: { name: "Alice" },
	period: { from: "2026-05-25", to: "2026-05-31", preset: "last_week" },
	timezone: "Asia/Tokyo",
	locale: "en",
	generatedAt: new Date("2026-06-01T09:00:00Z"),
	workspaces: [
		{ id: "ws1", slug: "acme", name: "Acme" },
		{ id: "ws2", slug: "labs", name: "Labs" },
	],
	projects: [
		{ id: "p1", slug: "spantail", name: "Spantail", workspaceId: "ws1" },
		{ id: "p2", slug: "website", name: "Website", workspaceId: "ws1" },
		{ id: "p3", slug: "research", name: "Research", workspaceId: "ws2" },
	],
	users: [
		{ id: "u1", name: "Alice" },
		{ id: "u2", name: "Bob" },
	],
	entries: [
		entry("e1", "p1", "u1", "2026-05-25", 90, "Designed the scope schema", [
			"api",
		]),
		entry("e2", "p1", "u2", "2026-05-25", 45, "Reviewed the schema design", [
			"review",
		]),
		entry("e3", "p2", "u1", "2026-05-26", 120, "Rebuilt the landing page", []),
		entry("e4", "p1", "u1", "2026-05-27", 60, "Implemented date presets", [
			"api",
		]),
		entry("e5", "p3", "u2", "2026-05-27", 180, "Benchmarked D1 queries", [
			"perf",
		]),
		entry("e6", "p2", "u2", "2026-05-28", 30, "Fixed the contact form", []),
		entry("e7", "p1", "u2", "2026-05-29", 75, "Wired the run endpoint", [
			"api",
		]),
		entry("e8", "p3", "u1", "2026-05-31", 150, "Wrote the benchmark report", [
			"perf",
			"docs",
		]),
	],
	agentSessions: [
		agentSession("s1", seat, "p1", "u1", "2026-05-25", 25 * 60_000, [
			usage("claude-opus-4-8", 600, 300),
			usage("claude-haiku-4-5", 100, 50),
		]),
		agentSession("s2", seat, "p1", "u1", "2026-05-26", 20 * 60_000, [
			usage("claude-opus-4-8", 300, 200),
		]),
		// Usage and agent time the agent did not report: unknown, never 0.
		agentSession("s3", codex, "p3", "u2", "2026-05-27", null, null),
		// No project (ON DELETE SET NULL), and a session not tied to an agent.
		agentSession("s4", null, null, "u1", "2026-05-28", 15 * 60_000, [
			usage("claude-opus-4-8", 100, 100),
		]),
	],
};

function usage(model: string, inputTokens: number, outputTokens: number) {
	return {
		model,
		inputTokens,
		outputTokens,
		cacheReadTokens: 1000,
		cacheCreationTokens: 0,
	};
}

function agentSession(
	id: string,
	agent: typeof seat | typeof codex | null,
	projectId: string | null,
	userId: string,
	date: string,
	agentTimeMs: number | null,
	modelUsage: ReturnType<typeof usage>[] | null,
) {
	return {
		id,
		workspaceId: projectId === "p3" ? "ws2" : "ws1",
		projectId,
		userId,
		agent,
		product: agent?.product ?? ("claude_code" as const),
		// s3 ran as Bob's bot.
		botName: id === "s3" ? "nightly" : null,
		title: `Session ${id}`,
		date,
		startedAt: `${date}T00:00:00.000Z`,
		endedAt: null,
		agentTimeMs,
		usage: modelUsage,
		refs: id === "s1" ? ["github:acme/spantail#5"] : null,
	};
}

function entry(
	id: string,
	projectId: string,
	userId: string,
	entryDate: string,
	durationMinutes: number,
	description: string,
	tags: string[],
) {
	return {
		id,
		workspaceId: projectId === "p3" ? "ws2" : "ws1",
		projectId,
		userId,
		entryDate,
		durationMinutes,
		description,
		note: null,
		tags,
	};
}

it("renders the default template (golden)", async () => {
	const rendered = await renderReport(DEFAULT_BODY, fixture);
	await expect(rendered).toMatchFileSnapshot("./report-golden/default.md");
});

it("formats report dates with a weekday and locale-aware year via format_date", async () => {
	const body =
		"{{ period.from | format_date }} / {{ period.from | format_date: 'year' }} / {{ period.from | format_date: 'no-year' }}";
	// The generation year is 2026 (Asia/Tokyo), so the default omits the year for
	// a 2026 date, 'year' forces it, and 'no-year' drops it.
	expect(await renderReport(body, fixture)).toBe(
		"Mon, May 25 / Mon, May 25, 2026 / Mon, May 25",
	);
	expect(await renderReport(body, { ...fixture, locale: "ja" })).toBe(
		"5月25日(月) / 2026年5月25日(月) / 5月25日(月)",
	);
});

it("returns non-date input unchanged from format_date (no truncation)", async () => {
	expect(await renderReport("{{ report.name | format_date }}", fixture)).toBe(
		"Team weekly",
	);
});

it("omits the notes section when the note is null", async () => {
	const rendered = await renderReport(DEFAULT_BODY, {
		...fixture,
		report: { name: "Daily", note: null },
	});
	expect(rendered).not.toContain("## Notes");
});

it("escapes entry content so a raw-HTML block cannot swallow the report", async () => {
	// A tag with a newline followed by a block-level HTML opener (`<!--`) would,
	// unescaped, start a CommonMark HTML block that runs to end-of-document and
	// collapses every later section into raw text (#173). Output escaping turns
	// `<` into `&lt;`, so the construct never forms.
	const rendered = await renderReport(DEFAULT_BODY, {
		...fixture,
		entries: [
			entry("e1", "p1", "u1", "2026-05-25", 60, "Shipped the billing fix", [
				"qa-broken",
				"x\n<!--internal",
			]),
		],
	});
	expect(rendered).toContain("&lt;!--internal");
	expect(rendered).not.toContain("<!--internal");
	// Sections after the entry stay intact rather than being swallowed. Assert
	// the footer line exists without pinning the date format (covered by the
	// format_date test above) so a display-policy change can't break this test.
	expect(rendered).toMatch(/_Generated .+_/);
});

it("renders an empty-period placeholder", async () => {
	const rendered = await renderReport(DEFAULT_BODY, {
		...fixture,
		entries: [],
	});
	expect(rendered).toContain("_No work entries in this period._");
});

it("computes totals and group ordering in the context", () => {
	const context = buildReportContext(fixture) as {
		totals: { minutes: number; hours: number; entries: number };
		groups: {
			by_date: Array<{ key: string }>;
			by_project: Array<{ name?: string; total_minutes: number }>;
		};
		entries: Array<{ project_name: string; user_name: string }>;
	};
	// Work totals stay human-only: agent activity is never added to them.
	expect(context.totals).toMatchObject({
		minutes: 750,
		hours: 12.5,
		entries: 8,
	});
	expect(context.groups.by_date.map((g) => g.key)).toEqual([
		"2026-05-25",
		"2026-05-26",
		"2026-05-27",
		"2026-05-28",
		"2026-05-29",
		"2026-05-31",
	]);
	expect(context.groups.by_project.map((g) => g.name)).toEqual([
		"Research",
		"Spantail",
		"Website",
	]);
	expect(context.entries[0]?.project_name).toBe("Spantail");
	expect(context.entries[0]?.user_name).toBe("Alice");
});

it("groups entries from a deleted project under a no-project placeholder", () => {
	const context = buildReportContext({
		...fixture,
		entries: [
			entry("e1", "p1", "u1", "2026-05-25", 60, "Kept its project", []),
			// projectId is null when the project was deleted (ON DELETE SET NULL).
			{
				id: "e2",
				workspaceId: "ws1",
				projectId: null,
				userId: "u1",
				entryDate: "2026-05-26",
				durationMinutes: 30,
				description: "Orphaned by a project deletion",
				note: null,
				tags: [],
			},
		],
	}) as {
		groups: { by_project: Array<{ key: string; name?: string }> };
		entries: Array<{ project_id: string; project_name: string }>;
	};
	const orphan = context.entries.find((e) => e.project_id === "");
	expect(orphan?.project_name).toBe("(no project)");
	expect(context.groups.by_project.map((g) => g.name)).toContain(
		"(no project)",
	);
});

it("rejects disabled tags", async () => {
	await expect(renderReport("{% include 'other' %}", fixture)).rejects.toThrow(
		/disabled/,
	);
});

it("rejects unknown filters", async () => {
	await expect(
		renderReport("{{ report.name | dangerous }}", fixture),
	).rejects.toThrow(/dangerous/);
});

it("blocks prototype access and renders unknown variables as empty", async () => {
	expect(await renderReport("[{{ entries[0].constructor }}]", fixture)).toBe(
		"[]",
	);
	expect(await renderReport("[{{ nonexistent.thing }}]", fixture)).toBe("[]");
});

it("exposes user and a period label for name/note templates", async () => {
	const rendered = await renderReport(
		"{{ workspaces[0].name }} {{ user.name }} {{ period.label }}",
		fixture,
	);
	expect(rendered).toBe("Acme Alice 2026-05-25 – 2026-05-31");
});

it("renders name/note templates with a scope-only context (no entries)", async () => {
	// The compose preview renders name/note Liquid before any entries exist.
	const scopeOnly: ReportContextInput = {
		...fixture,
		entries: [],
		agentSessions: [],
	};
	expect(
		await renderReport(
			"{% if workspaces.size > 0 %}{{ workspaces[0].name }} {% endif %}{{ user.name }}",
			scopeOnly,
		),
	).toBe("Acme Alice");
});

it("exposes agent sessions with unknown quantities kept null", () => {
	const context = buildReportContext(fixture) as {
		agent_sessions: Array<Record<string, unknown>>;
	};
	const [s1, , s3, s4] = context.agent_sessions;
	// Tokens sum the session's models; agent time is in minutes.
	expect(s1).toMatchObject({
		agent_name: "Claude Code",
		product: "claude_code",
		project_name: "Spantail",
		agent_time_minutes: 25,
		input_tokens: 700,
		output_tokens: 350,
		cache_read_tokens: 2000,
		models: ["claude-opus-4-8", "claude-haiku-4-5"],
		refs: ["github:acme/spantail#5"],
	});
	expect(s3).toMatchObject({
		agent_name: "Night shift",
		agent_time_minutes: null,
		input_tokens: null,
		output_tokens: null,
		models: [],
	});
	// No agent: its product's unknown agent. No project: the placeholder.
	expect(s4).toMatchObject({
		agent_id: "unknown:claude_code",
		agent_name: "Claude Code - Unknown",
		project_id: "",
		project_name: "(no project)",
	});
});

it("groups sessions per agent with counts and unknown counts", () => {
	const context = buildReportContext(fixture) as Record<string, unknown> & {
		agent_groups: { by_agent: Array<Record<string, unknown>> };
	};
	expect(context.agent_groups.by_agent).toEqual([
		expect.objectContaining({
			name: "Claude Code",
			product: "claude_code",
			session_count: 2,
			input_tokens: 1000,
			output_tokens: 550,
			unknown_tokens_count: 0,
			agent_time_minutes: 45,
			unknown_agent_time_count: 0,
		}),
		expect.objectContaining({
			name: "Claude Code - Unknown",
			session_count: 1,
		}),
		expect.objectContaining({
			name: "Night shift",
			product: "codex",
			session_count: 1,
			input_tokens: null,
			output_tokens: null,
			unknown_tokens_count: 1,
			agent_time_minutes: null,
			unknown_agent_time_count: 1,
		}),
	]);
	expect(context).not.toHaveProperty("agent_entries");
});

it("rounds agent time once, after adding sessions up", () => {
	// 120 sessions of 20 seconds: 40 minutes, not 120 rounded-down zeros.
	const sessions = Array.from({ length: 120 }, (_, i) =>
		agentSession(`q${i}`, seat, "p1", "u1", "2026-05-25", 20_000, null),
	);
	const context = buildReportContext({
		...fixture,
		agentSessions: sessions,
	}) as {
		agent_groups: { by_agent: Array<{ agent_time_minutes: number }> };
		totals: { agents: { agent_time_minutes: number } };
	};
	expect(context.agent_groups.by_agent[0]?.agent_time_minutes).toBe(40);
	expect(context.totals.agents.agent_time_minutes).toBe(40);
});

it("groups sessions on other keys with tokens only per agent", () => {
	const context = buildReportContext(fixture) as {
		agent_groups: Record<string, Array<Record<string, unknown>>>;
		totals: { agents: Record<string, unknown> };
	};
	const byUser = context.agent_groups.by_user ?? [];
	const alice = byUser.find((g) => g.name === "Alice");
	// Alice ran s1, s2 (Claude Code) and s4 (no agent): two agents, never
	// summed into one token figure.
	expect(alice).toMatchObject({
		session_count: 3,
		agent_time_minutes: 60,
		unknown_agent_time_count: 0,
		tokens_by_agent: [
			{ agent_name: "Claude Code", input_tokens: 1000, output_tokens: 550 },
			{ agent_name: "Claude Code - Unknown", input_tokens: 100 },
		],
	});
	expect(alice).not.toHaveProperty("input_tokens");
	expect(context.agent_groups.by_date?.map((g) => g.key)).toEqual([
		"2026-05-25",
		"2026-05-26",
		"2026-05-27",
		"2026-05-28",
	]);
	expect(context.agent_groups.by_project?.map((g) => g.name)).toContain(
		"(no project)",
	);
	// Only bot sessions are grouped by bot: a bot is its user and its name.
	expect(context.agent_groups.by_bot).toEqual([
		expect.objectContaining({
			key: "u2:nightly",
			name: "nightly",
			session_count: 1,
		}),
	]);
	// Counts and agent time across agents; no token total.
	expect(context.totals.agents).toEqual({
		sessions: 4,
		agent_time_minutes: 60,
		unknown_agent_time_count: 1,
		unknown_tokens_count: 1,
	});
});

it("renders agent activity in a template", async () => {
	const body =
		"{% for g in agent_groups.by_agent %}{{ g.name }}: {% if g.input_tokens == nil %}unknown{% else %}{{ g.input_tokens }}/{{ g.output_tokens }}{% endif %}{% unless forloop.last %} | {% endunless %}{% endfor %}";
	const rendered = await renderReport(body, fixture);
	expect(rendered).toBe(
		"Claude Code: 1000/550 | Claude Code - Unknown: 100/100 | Night shift: unknown",
	);
});
