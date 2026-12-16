import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	slugSchema,
	tagSchema,
	timezoneSchema,
	tokenScopeSchema,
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
	// Where the user's local dates and clock are.
	timezone: timezoneSchema,
});

const workspaceConfigSchema = z.object({
	key: z.string().min(1),
	slug: slugSchema,
	name: z.string().min(1).max(100),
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
	// The GitHub repository linked to the project ("owner/repo"); its issues and
	// pull requests are generated. Omitted: the project has no repository.
	repo: z
		.string()
		.regex(/^[a-z0-9-]+\/[a-z0-9-]+$/)
		.optional(),
});

const placeholderTextSchema = z.string().min(1).max(200);

// A task: one story told by everything that mentions it. `work` are the entries
// logged on it in order, `asks` the titles of the sessions run for it, and
// `issue` and `pulls` its GitHub items, in a project with a repository.
const taskSchema = z.object({
	by: z.string().min(1),
	// A noun phrase that fits into the phases and messages: "the pick list screen".
	topic: z.string().min(1).max(80),
	branch: slugSchema.optional(),
	issue: z.string().min(1).max(200).optional(),
	pulls: z.array(z.string().min(1).max(200)).default([]),
	tags: z.array(tagSchema).min(1),
	work: z
		.array(
			z.union([
				z
					.string()
					.min(1)
					.max(200)
					.transform((did) => ({ did, note: null })),
				z.object({ did: z.string().min(1).max(200), note: z.string().min(1) }),
			]),
		)
		.min(1),
	asks: z.array(z.string().min(1).max(200)).default([]),
});
export type TaskConfig = z.output<typeof taskSchema>;

// A step most tasks go through: what the entry says, what an agent is asked,
// and the entry's tag.
const phaseSchema = z.object({
	did: placeholderTextSchema,
	ask: placeholderTextSchema,
	tag: tagSchema,
});
export type PhaseConfig = z.infer<typeof phaseSchema>;

const tasksConfigSchema = z.object({
	// In the order they happen: tests, review, trial, edge cases, docs, rollout.
	phases: z.array(phaseSchema).length(6),
	// By project, oldest first; the last one of each person is in progress.
	tasks: z.record(z.string(), z.array(taskSchema).min(1)),
});

// The text people write around reports; see messages.yaml for the placeholders.
const messagesConfigSchema = z.object({
	daily: z.object({
		inProgress: z.array(placeholderTextSchema).min(1),
		finished: z.array(placeholderTextSchema).min(1),
	}),
	weekly: z.array(placeholderTextSchema).min(1),
	monthly: z.array(placeholderTextSchema).min(1),
	notes: z.object({
		finished: placeholderTextSchema,
		inProgress: placeholderTextSchema,
	}),
	discussions: z
		.array(
			z.object({
				comment: placeholderTextSchema,
				reply: placeholderTextSchema,
			}),
		)
		.min(1),
});

// How often a member works a project: `daily` every working day, the rest on a
// deterministic subset (often ≈ most days, weekly ≈ once a week, occasional ≈ a
// few days a month) so a week is mostly the main engagement with lighter
// internal and cross-client help mixed in.
export const cadenceSchema = z
	.enum(["daily", "often", "weekly", "occasional"])
	.default("daily");
export type Cadence = z.infer<typeof cadenceSchema>;

/** The working days, as `routine` names them; Monday first. */
export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri"] as const;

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
	// Recurring work: a day's first entry is on the current task, the others are
	// the weekday's routine, in order.
	routine: z
		.record(
			z.enum(WEEKDAYS),
			z
				.array(z.object({ did: z.string().min(1).max(200), tag: tagSchema }))
				.min(1),
		)
		.optional(),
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
		otherTitles: z.array(z.string().min(1).max(200)).min(1).optional(),
	})
	.refine(
		(line) => line.perDay === undefined || line.sessions === undefined,
		"an agent line sets at most one of perDay and sessions",
	)
	.refine(
		(line) =>
			(line.other === undefined) === (line.otherRepo === undefined) &&
			(line.other === undefined) === (line.otherTitles === undefined),
		"an agent line sets other, otherRepo and otherTitles together",
	);
export type AgentLine = z.infer<typeof agentLineSchema>;

// A member's bot: the name it claims, the agent it runs on (by `account`),
// the projects it names as its destination, and how often it runs. `refs`
// picks what it works on: issues, pull requests, or either. `titles` are its
// sessions', with the task's {topic}, {issue} or {pull}.
const botLineSchema = z.object({
	name: z.string().min(1),
	account: z.string().min(1),
	projects: z.array(z.string().min(1)).min(1),
	perDay: z.number().positive(),
	refs: z.enum(["issue", "pull_request", "any"]).default("any"),
	titles: z.array(placeholderTextSchema).min(1),
});
export type BotLine = z.infer<typeof botLineSchema>;

const workPatternsConfigSchema = z.object({
	// A member's lines, in the order of their day.
	allocations: z.record(z.string(), z.array(allocationLineSchema).min(1)),
	// Members who log start and end times; the others log durations only.
	clocked: z.array(z.string().min(1)).default([]),
	devices: z.record(z.string(), z.array(deviceSchema).min(1)).default({}),
	agents: z.record(z.string(), z.array(agentLineSchema).min(1)).default({}),
	bots: z.record(z.string(), z.array(botLineSchema).min(1)).default({}),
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

const oauthAppFields = {
	name: z.string().min(1).max(100),
	scopes: z.array(tokenScopeSchema).min(1),
	approvedBy: z.array(z.string().min(1)).default([]),
};

const instanceConfigSchema = z.object({
	emailEnabled: z.boolean().default(false),
	googleOAuthEnabled: z.boolean().default(false),
	githubOAuthEnabled: z.boolean().default(false),
	// The instance's GitHub App, registered with placeholder keys and installed
	// nowhere: an installation would make the app call GitHub with them.
	githubApp: z.object({ slug: slugSchema, owner: slugSchema }).optional(),
	// Apps approved through OAuth: `server` and `script` ones registered by the
	// instance admin, and `mcp` clients named by their own address.
	oauthApps: z
		.array(
			z.discriminatedUnion("kind", [
				z.object({
					kind: z.literal("server"),
					redirectUri: z.url(),
					...oauthAppFields,
				}),
				z.object({ kind: z.literal("script"), ...oauthAppFields }),
				z.object({
					kind: z.literal("mcp"),
					clientId: z.url(),
					...oauthAppFields,
				}),
			]),
		)
		.default([]),
});

export type UserConfig = z.infer<typeof userConfigSchema>;
export type WorkspaceConfig = z.infer<typeof workspaceConfigSchema>;
export type MemberConfig = z.infer<typeof memberConfigSchema>;
export type ProjectConfig = z.infer<typeof projectConfigSchema>;
export type WorkPatternsConfig = z.infer<typeof workPatternsConfigSchema>;
export type ReportRouteConfig = z.infer<typeof reportRouteSchema>;
export type InstanceConfig = z.infer<typeof instanceConfigSchema>;
export type TasksConfig = z.output<typeof tasksConfigSchema>;
export type MessagesConfig = z.infer<typeof messagesConfigSchema>;

export interface SeedConfig {
	users: UserConfig[];
	workspaces: WorkspaceConfig[];
	members: MemberConfig[];
	projects: ProjectConfig[];
	phases: PhaseConfig[];
	/** By project key. */
	tasks: TasksConfig["tasks"];
	messages: MessagesConfig;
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
	const { phases, tasks } = read(dataDir, "tasks.yaml", tasksConfigSchema);
	const config: SeedConfig = {
		phases,
		tasks,
		messages: read(dataDir, "messages.yaml", messagesConfigSchema),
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
	const repoByProject = new Map(config.projects.map((p) => [p.key, p.repo]));
	for (const [projectKey, tasks] of Object.entries(config.tasks)) {
		if (!projectKeys.has(projectKey))
			fail(`tasks for unknown project ${projectKey}`);
		for (const task of tasks) {
			if (!userKeys.has(task.by))
				fail(`task "${task.topic}" is by unknown user ${task.by}`);
			const onGithub = Boolean(
				task.issue && task.branch && task.pulls.length > 0,
			);
			if (onGithub !== Boolean(repoByProject.get(projectKey)))
				fail(
					`task "${task.topic}" needs an issue, pulls and a branch exactly when ${projectKey} has a repo`,
				);
		}
	}
	for (const userKey of config.workPatterns.clocked)
		if (!userKeys.has(userKey)) fail(`clocked names unknown user ${userKey}`);
	for (const app of config.instance.oauthApps)
		for (const userKey of app.approvedBy)
			if (!userKeys.has(userKey))
				fail(`${app.name} is approved by unknown user ${userKey}`);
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
			if (!config.tasks[line.project]?.some((task) => task.by === userKey))
				fail(`${userKey} works on ${line.project} without a task`);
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
