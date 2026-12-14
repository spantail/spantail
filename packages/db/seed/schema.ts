import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	slugSchema,
	tagSchema,
	timezoneSchema,
	workspaceAccentColorSchema,
	workspaceRoleSchema,
} from "@spantail/core";
import { parse } from "yaml";
import { z } from "zod";

/** Content language of a workspace / template. */
export const languageSchema = z.enum(["en", "ja"]);
export type Language = z.infer<typeof languageSchema>;

const userConfigSchema = z.object({
	key: z.string().min(1),
	name: z.string().min(1).max(100),
	email: z.email(),
	isAdmin: z.boolean().default(false),
	canManageTemplates: z.boolean().default(false),
});

const workspaceConfigSchema = z.object({
	key: z.string().min(1),
	slug: slugSchema,
	name: z.string().min(1).max(100),
	timezone: timezoneSchema,
	language: languageSchema,
	// At-a-glance accent theme; defaults to neutral for datasets that omit it.
	accentColor: workspaceAccentColorSchema.default("neutral"),
	// Client workspaces get their monthly reports published as share links.
	client: z.boolean().default(false),
});

const memberConfigSchema = z.object({
	workspace: z.string().min(1),
	user: z.string().min(1),
	role: workspaceRoleSchema,
});

const projectConfigSchema = z.object({
	key: z.string().min(1),
	workspace: z.string().min(1),
	slug: slugSchema,
	name: z.string().min(1).max(100),
	description: z.string().max(1000).optional(),
	// Color marker as an OKLCH hue (0–359).
	hue: z.number().int().min(0).max(359),
	// Concrete task phrases the generator draws from; authored in the workspace language.
	activities: z.array(z.string().min(1).max(200)).min(1),
	// The GitHub repository linked to the project ("owner/repo"); its issues and
	// pull requests are generated. Omitted: the project has no repository.
	repo: z
		.string()
		.regex(/^[a-z0-9-]+\/[a-z0-9-]+$/)
		.optional(),
});

// How often a member works a project: `daily` every working day, the rest on a
// deterministic subset (often ≈ most days, weekly ≈ once a week, occasional ≈ a
// few days a month) so a week is mostly the main engagement with lighter
// internal and cross-client help mixed in.
export const cadenceSchema = z
	.enum(["daily", "often", "weekly", "occasional"])
	.default("daily");
export type Cadence = z.infer<typeof cadenceSchema>;

const allocationLineSchema = z.object({
	project: z.string().min(1),
	minutes: z.number().int().positive(),
	cadence: cadenceSchema,
	// How many entries a worked day's minutes are split into: a count, or a
	// [min, max] range picked per day.
	entries: z
		.union([
			z.number().int().positive(),
			z.tuple([z.number().int().positive(), z.number().int().positive()]),
		])
		.default(1),
	// The last this many days the line is worked give its entries times, back
	// to back from 09:00 in the workspace's timezone: each day's pieces keep
	// both times, the start only, or the end only, in turn, and are logged in
	// reverse. Other entries carry a duration only.
	timedDays: z.number().int().positive().optional(),
});

// A member's signed-in device: a machine they signed in on, or an
// environment token they placed in CI. `revokedAfterDays` revokes it that many
// days into the window; what it sent stays.
const deviceSchema = z.object({
	name: z.string().min(1),
	kind: z.enum(["machine", "environment"]).default("machine"),
	revokedAfterDays: z.number().int().positive().optional(),
});

// An agent a member runs, from one AI provider account: `account` tells two
// seats of a product apart, `provider` names an API key's cloud, and
// `unknown` is the agent of activity whose account is not known. Its sessions
// arrive from `devices` (an environment token's carry OTel facts only) and
// work on `projects` (default: the member's allocated ones): `perDay` on
// average each working day — only over the window's first `firstDays` days
// when set — or exactly `sessions` over the last four weeks (so every period
// preset from "Last 30 days" lists them all). `other` sends that share to
// Other, as work in `otherRepo`. A line with neither count runs only bots.
const agentLineSchema = z
	.object({
		agent: z.enum([
			"claude-seat",
			"claude-api-key",
			"codex-seat",
			"claude-unknown",
		]),
		account: z.string().min(1).default("main"),
		provider: z.enum(["bedrock", "vertex"]).optional(),
		name: z.string().min(1).optional(),
		devices: z.array(z.string().min(1)).min(1),
		projects: z.array(z.string().min(1)).optional(),
		perDay: z.number().positive().optional(),
		firstDays: z.number().int().positive().optional(),
		sessions: z.number().int().positive().optional(),
		other: z.number().gt(0).max(1).optional(),
		otherRepo: z.string().min(1).optional(),
	})
	.refine(
		(line) => line.perDay === undefined || line.sessions === undefined,
		"an agent line sets at most one of perDay and sessions",
	);
export type AgentLine = z.infer<typeof agentLineSchema>;

// A member's bot: the name it claims, the agent it runs on (by `account`),
// the projects it names as its destination, and how often it runs. `refs`
// picks what it works on: issues, pull requests, or either.
const botLineSchema = z.object({
	name: z.string().min(1),
	account: z.string().min(1),
	projects: z.array(z.string().min(1)).min(1),
	perDay: z.number().positive(),
	refs: z.enum(["issue", "pull_request", "any"]).default("any"),
});
export type BotLine = z.infer<typeof botLineSchema>;

const workPatternsConfigSchema = z.object({
	allocations: z.record(z.string(), z.array(allocationLineSchema).min(1)),
	devices: z.record(z.string(), z.array(deviceSchema).min(1)).default({}),
	agents: z.record(z.string(), z.array(agentLineSchema).min(1)).default({}),
	bots: z.record(z.string(), z.array(botLineSchema).min(1)).default({}),
	tags: z.object({
		en: z.array(tagSchema).min(1),
		ja: z.array(tagSchema).min(1),
	}),
});

// A combined cross-workspace daily report: one sender, the workspaces it spans
// (first is the anchor). Recipients are derived from membership, not declared.
const reportRouteSchema = z.object({
	sender: z.string().min(1),
	workspaces: z
		.array(z.string().min(1))
		.min(2)
		.refine(
			(ws) => new Set(ws).size === ws.length,
			"a route's workspaces must be distinct",
		),
});

const instanceConfigSchema = z.object({
	emailEnabled: z.boolean().default(false),
	googleOAuthEnabled: z.boolean().default(false),
	githubOAuthEnabled: z.boolean().default(false),
});

export type UserConfig = z.infer<typeof userConfigSchema>;
export type WorkspaceConfig = z.infer<typeof workspaceConfigSchema>;
export type MemberConfig = z.infer<typeof memberConfigSchema>;
export type ProjectConfig = z.infer<typeof projectConfigSchema>;
export type WorkPatternsConfig = z.infer<typeof workPatternsConfigSchema>;
export type ReportRouteConfig = z.infer<typeof reportRouteSchema>;
export type InstanceConfig = z.infer<typeof instanceConfigSchema>;

export interface SeedConfig {
	users: UserConfig[];
	workspaces: WorkspaceConfig[];
	members: MemberConfig[];
	projects: ProjectConfig[];
	workPatterns: WorkPatternsConfig;
	reportRoutes: ReportRouteConfig[];
	instance: InstanceConfig;
}

function read<T>(dataDir: string, file: string, schema: z.ZodType<T>): T {
	const path = join(dataDir, file);
	const raw = parse(readFileSync(path, "utf8"));
	const result = schema.safeParse(raw);
	if (!result.success) {
		throw new Error(
			`Invalid seed data in ${path}:\n${z.prettifyError(result.error)}`,
		);
	}
	return result.data;
}

/**
 * Loads and validates every YAML data file from `dataDir`, then checks
 * cross-references. The generation logic lives here in code; `dataDir` selects
 * which dataset (e.g. examples/demo/db/seed) supplies the data.
 */
export function loadConfig(dataDir: string): SeedConfig {
	const config: SeedConfig = {
		users: read(dataDir, "users.yaml", z.array(userConfigSchema).min(1)),
		workspaces: read(
			dataDir,
			"workspaces.yaml",
			z.array(workspaceConfigSchema).min(1),
		),
		members: read(dataDir, "members.yaml", z.array(memberConfigSchema).min(1)),
		projects: read(
			dataDir,
			"projects.yaml",
			z.array(projectConfigSchema).min(1),
		),
		workPatterns: read(dataDir, "work-patterns.yaml", workPatternsConfigSchema),
		reportRoutes: read(
			dataDir,
			"report-routes.yaml",
			z.array(reportRouteSchema),
		),
		instance: read(dataDir, "instance.yaml", instanceConfigSchema),
	};
	validateReferences(config);
	return config;
}

function validateReferences(config: SeedConfig): void {
	const userKeys = new Set(config.users.map((u) => u.key));
	const wsKeys = new Set(config.workspaces.map((w) => w.key));
	const projectKeys = new Set(config.projects.map((p) => p.key));

	const fail = (msg: string): never => {
		throw new Error(`Invalid seed data: ${msg}`);
	};

	for (const p of config.projects) {
		if (!wsKeys.has(p.workspace))
			fail(`project ${p.key} workspace ${p.workspace} is unknown`);
	}
	for (const m of config.members) {
		if (!wsKeys.has(m.workspace))
			fail(`member references unknown workspace ${m.workspace}`);
		if (!userKeys.has(m.user)) fail(`member references unknown user ${m.user}`);
	}
	const { devices, agents, bots } = config.workPatterns;
	for (const [userKey, lines] of Object.entries(agents)) {
		if (!config.workPatterns.allocations[userKey])
			fail(`agents for ${userKey}, who has no allocation to work on`);
		const names = new Set((devices[userKey] ?? []).map((d) => d.name));
		for (const line of lines) {
			for (const device of line.devices)
				if (!names.has(device)) fail(`${userKey} has no device ${device}`);
			for (const project of line.projects ?? [])
				if (!projectKeys.has(project))
					fail(`agent of ${userKey} references unknown project ${project}`);
		}
	}
	for (const [userKey, lines] of Object.entries(bots)) {
		const accounts = new Set((agents[userKey] ?? []).map((a) => a.account));
		for (const line of lines) {
			if (!accounts.has(line.account))
				fail(`bot ${line.name} of ${userKey} runs on no agent ${line.account}`);
			for (const project of line.projects)
				if (!projectKeys.has(project))
					fail(`bot ${line.name} references unknown project ${project}`);
		}
	}
	for (const [userKey, lines] of Object.entries(
		config.workPatterns.allocations,
	)) {
		if (!userKeys.has(userKey))
			fail(`allocation references unknown user ${userKey}`);
		for (const line of lines) {
			if (!projectKeys.has(line.project))
				fail(
					`allocation for ${userKey} references unknown project ${line.project}`,
				);
		}
	}

	// Members per workspace, used to check both sender membership and that a
	// cross-workspace route resolves to at least one valid recipient.
	const membersByWs = new Map<string, Set<string>>();
	for (const m of config.members) {
		const set = membersByWs.get(m.workspace) ?? new Set<string>();
		set.add(m.user);
		membersByWs.set(m.workspace, set);
	}
	// One combined cross-workspace report per sender: duplicate senders would
	// skip per-workspace dailies for the union and emit overlapping reports.
	const routeSenders = new Set<string>();
	for (const route of config.reportRoutes) {
		if (routeSenders.has(route.sender))
			fail(`report route sender ${route.sender} appears more than once`);
		routeSenders.add(route.sender);
		if (!userKeys.has(route.sender))
			fail(`report route references unknown sender ${route.sender}`);
		for (const w of route.workspaces) {
			if (!wsKeys.has(w))
				fail(`report route references unknown workspace ${w}`);
			if (!membersByWs.get(w)?.has(route.sender))
				fail(`report route sender ${route.sender} is not a member of ${w}`);
		}
		// Mirror the app rule: a recipient must belong to every listed workspace.
		const eligible = [...userKeys].filter(
			(u) =>
				u !== route.sender &&
				route.workspaces.every((w) => membersByWs.get(w)?.has(u)),
		);
		if (eligible.length === 0)
			fail(
				`report route for ${route.sender} has no recipient in all of ${route.workspaces.join(", ")}`,
			);
	}
}
