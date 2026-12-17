import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ReportFilters, ReportFiltersInput } from "#core";
import {
	agentSessionGroupKeys,
	agentSessionProductSchema,
	batchWorkEntryItemSchema,
	dateRangePresetSchema,
	localDateSchema,
	MAX_LINKED_AGENT_SESSIONS,
	MAX_SUMMARY_GROUP_KEYS,
	MAX_WORK_ENTRIES_PER_BATCH,
	MAX_WORK_ENTRY_GITHUB_REFS,
	mailFolderSchema,
	mailScopeSchema,
	reactionEmojiSchema,
	tagSchema,
	workEntryGithubRefSchema,
	workEntryGroupKeys,
} from "#core";

import { SpantailApiError, type SpantailClient } from "./index";

type ToolResult = {
	content: Array<{ type: "text"; text: string }>;
	isError?: boolean;
};

function ok(data: unknown): ToolResult {
	return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}

function fail(error: unknown): ToolResult {
	const message =
		error instanceof SpantailApiError
			? `API error ${error.status} (${error.code}): ${error.message}`
			: error instanceof Error
				? error.message
				: String(error);
	return { content: [{ type: "text", text: message }], isError: true };
}

async function run(fn: () => Promise<unknown>): Promise<ToolResult> {
	try {
		return ok(await fn());
	} catch (error) {
		return fail(error);
	}
}

// The stdio CLI server registers extra local tools and reuses the same
// result/error formatting.
export { run as runTool };

/**
 * Flattened report-scope arguments shared by the report tools. The wire's
 * nested `filters` object is flattened into top-level fields so the tool
 * schemas stay small and unambiguous for an LLM caller.
 */
const reportScopeInputs = {
	workspaceId: z
		.string()
		.optional()
		.describe(
			"Workspace id to scope the report to; omit for instance scope " +
				"(all workspaces the token owner belongs to)",
		),
	projectIds: z
		.array(z.string())
		.max(50)
		.optional()
		.describe("Only entries of these project ids (requires workspaceId)"),
	userIds: z
		.array(z.string())
		.max(50)
		.optional()
		.describe("Only entries by these author user ids"),
	tags: z
		.array(tagSchema)
		.max(20)
		.optional()
		.describe("Only entries carrying at least one of these tags"),
	dateRangePreset: dateRangePresetSchema
		.optional()
		.describe(
			"Relative period, resolved in the token owner's timezone when the " +
				"report renders (mutually exclusive with from/to)",
		),
	from: localDateSchema
		.optional()
		.describe("Absolute period start YYYY-MM-DD (requires to)"),
	to: localDateSchema
		.optional()
		.describe("Absolute period end YYYY-MM-DD (requires from)"),
};

interface ReportScopeArgs {
	workspaceId?: string;
	allWorkspaces?: boolean;
	projectIds?: string[];
	userIds?: string[];
	tags?: string[];
	dateRangePreset?: z.infer<typeof dateRangePresetSchema>;
	from?: string;
	to?: string;
}

/**
 * Assembles the create/update wire filters from the flattened tool args. With
 * `base` (updating), omitted args keep the report's current filters.
 */
function assembleReportFilters(
	args: ReportScopeArgs,
	base?: ReportFilters,
): ReportFiltersInput {
	if (args.dateRangePreset && (args.from || args.to)) {
		throw new Error("dateRangePreset and from/to are mutually exclusive");
	}
	if ((args.from === undefined) !== (args.to === undefined)) {
		throw new Error("from and to must be given together");
	}

	const dateRange =
		args.dateRangePreset ??
		(args.from && args.to ? { from: args.from, to: args.to } : undefined) ??
		base?.dateRange;
	if (dateRange === undefined) {
		throw new Error("provide dateRangePreset or from and to");
	}

	let workspaceIds: string[];
	if (args.allWorkspaces) {
		if (args.workspaceId !== undefined) {
			throw new Error("workspaceId and allWorkspaces are mutually exclusive");
		}
		workspaceIds = [];
	} else if (args.workspaceId !== undefined) {
		workspaceIds = [args.workspaceId];
	} else if (base) {
		if (base.workspaceIds.length > 1) {
			throw new Error(
				"this report has a legacy multi-workspace scope; pass a workspaceId",
			);
		}
		workspaceIds = base.workspaceIds;
	} else {
		workspaceIds = [];
	}

	// An inherited project filter only makes sense in the workspace it belongs
	// to; drop it when the workspace scope changes.
	const sameWorkspace = base && workspaceIds[0] === base.workspaceIds[0];
	return {
		workspaceIds,
		projectIds:
			args.projectIds ?? (sameWorkspace ? base.projectIds : undefined),
		userIds: args.userIds ?? base?.userIds,
		tags: args.tags ?? base?.tags,
		dateRange,
	};
}

/**
 * Registers the Spantail tool set on an MCP server. Tools are thin clients of
 * the REST API via the given SpantailClient; the same registration is used by
 * the remote /mcp endpoint (loopback fetch) and the stdio CLI server.
 */
// The sessions to link to a work entry, by id (from list_agent_sessions).
const agentSessionIdsInput = z
	.array(z.string().min(1))
	.max(MAX_LINKED_AGENT_SESSIONS)
	.optional()
	.describe(
		"Optional ids of agent sessions to link (from list_agent_sessions): your " +
			"own sessions in the entry's workspace. Linking adds nothing up — the " +
			"work time stays on the entry and the agent's on its sessions.",
	);

// The filters list_agent_sessions and get_agent_session_summary share.
const agentSessionFilterInput = {
	workspaceId: z
		.string()
		.optional()
		.describe("Workspace id; omit and set other: true for Other"),
	other: z
		.boolean()
		.optional()
		.describe("true lists your own sessions in Other instead"),
	projectId: z.string().optional().describe("Only this project's"),
	agentId: z
		.string()
		.optional()
		.describe("Only this agent's (an id from list_agents)"),
	product: agentSessionProductSchema
		.optional()
		.describe("Only this product's: claude_code or codex"),
	botName: z
		.string()
		.min(1)
		.optional()
		.describe("Only the sessions a bot ran, by the name it claimed"),
	from: localDateSchema
		.optional()
		.describe("Start date YYYY-MM-DD (inclusive), by the session's start"),
	to: localDateSchema
		.optional()
		.describe("End date YYYY-MM-DD (inclusive), by the session's start"),
};

export function registerSpantailTools(
	server: McpServer,
	client: SpantailClient,
): void {
	server.registerTool(
		"list_workspaces",
		{
			title: "List workspaces",
			description:
				"List the workspaces the token owner belongs to, including each workspace id, " +
				"slug, and name. Call this first to resolve workspace ids.",
		},
		() => run(() => client.listWorkspaces()),
	);

	server.registerTool(
		"list_projects",
		{
			title: "List projects",
			description:
				"List the projects of a workspace with their ids, slugs, names, and status. " +
				"Use list_workspaces first to get the workspace id.",
			inputSchema: {
				workspaceId: z.string().describe("Workspace id from list_workspaces"),
			},
		},
		({ workspaceId }) => run(() => client.listProjects(workspaceId)),
	);

	server.registerTool(
		"log_work",
		{
			title: "Log work",
			description:
				"Create a work entry. Requires a workspace id and project id — resolve them " +
				"with list_workspaces and list_projects first. When entryDate is omitted the " +
				"server uses today in the token owner's timezone.",
			inputSchema: {
				workspaceId: z.string().describe("Workspace id"),
				projectId: z.string().describe("Project id within the workspace"),
				durationMinutes: z
					.number()
					.int()
					.positive()
					.describe("Time spent in minutes"),
				description: z.string().min(1).max(2000).describe("What was worked on"),
				entryDate: localDateSchema
					.optional()
					.describe(
						"Local date YYYY-MM-DD; defaults to today in the token owner's timezone",
					),
				note: z.string().max(10000).optional().describe("Optional longer note"),
				tags: z.array(tagSchema).max(20).optional().describe("Optional tags"),
				githubRefs: z
					.array(workEntryGithubRefSchema)
					.max(MAX_WORK_ENTRY_GITHUB_REFS)
					.optional()
					.describe(
						'Optional GitHub issues and pull requests the work belongs to, e.g. [{ "repo": "owner/repo", "number": 42 }]',
					),
				agentSessionIds: agentSessionIdsInput,
				productSessionId: z
					.string()
					.min(1)
					.max(200)
					.optional()
					.describe(
						"When logging the current session's work from inside a coding " +
							"agent, its session id ($CLAUDE_CODE_SESSION_ID in Claude " +
							"Code, $CODEX_SESSION_ID in Codex) — the server links that " +
							"session to this work entry. Omit when unset or " +
							"when logging unrelated past work.",
					),
			},
		},
		(input) => run(() => client.createWorkEntry(input)),
	);

	server.registerTool(
		"log_work_batch",
		{
			title: "Log multiple work entries",
			description:
				"Create up to 100 work entries in one atomic request (all or none) for a " +
				"single workspace. Each entry needs a projectId and an explicit entryDate " +
				"(YYYY-MM-DD) — resolve ids with list_workspaces and list_projects first. " +
				"externalId is normally omitted; set it only to keep a legacy system's id, " +
				"in which case re-sending the same externalId updates the entry instead of " +
				"duplicating it. For large file-based migrations prefer the CLI's " +
				"`spantail entries import`.",
			inputSchema: {
				workspaceId: z.string().describe("Workspace id"),
				entries: z
					.array(batchWorkEntryItemSchema)
					.min(1)
					.max(MAX_WORK_ENTRIES_PER_BATCH)
					.describe(
						"Entries; each needs projectId, entryDate, durationMinutes, description",
					),
			},
		},
		(input) => run(() => client.createWorkEntriesBatch(input)),
	);

	server.registerTool(
		"log_work_github",
		{
			title: "Log work against a GitHub issue",
			description:
				"Create a work entry for a GitHub issue/PR (#N). The server resolves the " +
				"project from its repo→project mapping and parses the raw args string — " +
				"do NOT call list_workspaces/list_projects first and do NOT parse the " +
				"duration or date yourself. Collect the repo's git remote URLs " +
				"(`git remote -v` fetch URLs) and pass them verbatim.",
			inputSchema: {
				remotes: z
					.array(z.string().min(1).max(500))
					.min(1)
					.max(10)
					.describe(
						"Git remote URLs of the working repo, verbatim and deduplicated",
					),
				issueNumber: z
					.number()
					.int()
					.positive()
					.max(10_000_000)
					.describe("The GitHub issue/PR number (the N in #N)"),
				args: z
					.string()
					.max(200)
					.describe(
						'Raw "<duration> [date]" string exactly as the user typed it, e.g. "2h yesterday"',
					),
				productSessionId: z
					.string()
					.min(1)
					.max(200)
					.optional()
					.describe(
						"When running inside a coding agent, its session id " +
							"($CLAUDE_CODE_SESSION_ID in Claude Code, $CODEX_SESSION_ID " +
							"in Codex) — the server links the current session " +
							"even when no branch or PR signal matches. Omit when unset.",
					),
				githubRefs: z
					.array(workEntryGithubRefSchema)
					.max(MAX_WORK_ENTRY_GITHUB_REFS - 1)
					.optional()
					.describe(
						'Optional further GitHub issues and pull requests the work also belongs to, besides #N, e.g. [{ "repo": "owner/repo", "number": 42 }]',
					),
				agentSessionIds: agentSessionIdsInput,
			},
		},
		(input) => run(() => client.logWorkFromGithub(input)),
	);

	server.registerTool(
		"list_entries",
		{
			title: "List work entries",
			description:
				"List work entries of a workspace, newest first (by date, then by when the work " +
				"ended; untimed entries last within a day). Filter by project, user, and " +
				"local-date range (inclusive).",
			inputSchema: {
				workspaceId: z.string().describe("Workspace id"),
				projectId: z.string().optional().describe("Filter by project id"),
				userId: z.string().optional().describe("Filter by author user id"),
				from: localDateSchema
					.optional()
					.describe("Start date YYYY-MM-DD (inclusive)"),
				to: localDateSchema
					.optional()
					.describe("End date YYYY-MM-DD (inclusive)"),
				limit: z
					.number()
					.int()
					.min(1)
					.max(200)
					.optional()
					.describe("Max results, default 50"),
			},
		},
		(input) => run(() => client.listWorkEntries(input)),
	);

	server.registerTool(
		"get_work_entry_summary",
		{
			title: "Summarize work entries",
			description:
				"Work entries matching the same filters as list_entries, grouped by up " +
				"to four keys (groupBy: date, project, user, tag; none: one group over " +
				"everything). Each group has the minutes logged and how many entries. " +
				"Grouped by tag, an entry counts under each of its tags (untagged ones " +
				"under tag null), so tag groups overlap: do not add them up.",
			inputSchema: {
				workspaceId: z.string().describe("Workspace id"),
				projectId: z.string().optional().describe("Filter by project id"),
				userId: z.string().optional().describe("Filter by author user id"),
				tag: z.string().optional().describe("Only entries carrying this tag"),
				from: localDateSchema
					.optional()
					.describe("Start date YYYY-MM-DD (inclusive)"),
				to: localDateSchema
					.optional()
					.describe("End date YYYY-MM-DD (inclusive)"),
				groupBy: z
					.array(z.enum(workEntryGroupKeys))
					.max(MAX_SUMMARY_GROUP_KEYS)
					.optional()
					.describe('Keys to group by, e.g. ["date", "project"]'),
			},
		},
		(input) => run(() => client.getWorkEntrySummary(input)),
	);

	server.registerTool(
		"list_agent_sessions",
		{
			title: "List agent sessions",
			description:
				"List AI agent sessions (one run of an agent each; separate from human " +
				"work entries — use list_entries for those), most recently active first: " +
				"one workspace's sessions you can read, or your own sessions in Other " +
				"(the activity that belongs to no workspace). Each session has its agent, " +
				"product, bot, project, title, start and end, agent time, tokens per " +
				"model, and references. A quantity the agent did not report is null, " +
				"never 0. For totals over a period use get_agent_session_summary instead.",
			inputSchema: {
				...agentSessionFilterInput,
				limit: z
					.number()
					.int()
					.min(1)
					.max(200)
					.optional()
					.describe("Max results, default 50"),
				offset: z
					.number()
					.int()
					.min(0)
					.optional()
					.describe("Rows to skip for pagination"),
			},
		},
		({ other, ...input }) =>
			run(() =>
				client.listAgentSessions({
					...input,
					...(other ? { destination: "other" as const } : {}),
				}),
			),
	);

	server.registerTool(
		"list_agent_session_calls",
		{
			title: "List an agent session's model calls",
			description:
				"List the model calls of one AI agent session, oldest first, its " +
				"subagents' among them (subagentId; null for the session's own). Each " +
				"has its time, model, tokens by kind (together, the session's tokens), " +
				"reasoning tokens (part of the output tokens), effort, service tier, " +
				"speed (Claude Code only), duration (Claude Code only), and time to " +
				"first chunk. The products measure the time to first chunk " +
				"differently, so never compare it between Claude Code and Codex. A fact " +
				"the agent did not report is null, never 0.",
			inputSchema: {
				sessionId: z.string().describe("Session id from list_agent_sessions"),
				limit: z
					.number()
					.int()
					.min(1)
					.max(1000)
					.optional()
					.describe("Max results, default 50"),
				offset: z
					.number()
					.int()
					.min(0)
					.optional()
					.describe("Rows to skip for pagination"),
			},
		},
		({ sessionId, ...page }) =>
			run(() => client.listAgentSessionCalls(sessionId, page)),
	);

	server.registerTool(
		"get_agent_session_summary",
		{
			title: "Summarize agent sessions",
			description:
				"Agent sessions matching the same filters as list_agent_sessions " +
				"(or all your own with mine: true), grouped by up to four keys " +
				"(groupBy: agent, product, date, workspace, project, user, bot; none: " +
				"one group over everything). Each group has its session count, agent " +
				"time in milliseconds (summed over the sessions that reported it; " +
				"null when none did), how many sessions left agent time or tokens " +
				"unknown, and byAgent: the same per agent, with input, output, and " +
				"cache tokens. Tokens are per agent: never add them up across agents. " +
				"Unknown is never 0.",
			inputSchema: {
				...agentSessionFilterInput,
				mine: z
					.boolean()
					.optional()
					.describe(
						"true summarizes all your own sessions: Other and every workspace",
					),
				groupBy: z
					.array(z.enum(agentSessionGroupKeys))
					.max(MAX_SUMMARY_GROUP_KEYS)
					.optional()
					.describe('Keys to group by, e.g. ["date", "agent"]'),
			},
		},
		({ other, mine, ...input }) =>
			run(() =>
				client.getAgentSessionSummary({
					...input,
					...(other ? { destination: "other" as const } : {}),
					...(mine ? { scope: "mine" as const } : {}),
				}),
			),
	);

	server.registerTool(
		"list_agents",
		{
			title: "List your agents",
			description:
				"Your own agents — each registered from one of your AI provider " +
				"accounts for one product (Claude Code, Codex) — with the name built " +
				"from it or the one you gave it. Use an agent's id to narrow " +
				"list_agent_sessions.",
			inputSchema: {},
		},
		() => run(() => client.listAiAgents()),
	);

	server.registerTool(
		"list_report_templates",
		{
			title: "List report templates",
			description:
				"List the instance's report templates. Returns ids usable as a " +
				"report's templateId.",
			inputSchema: {},
		},
		() => run(() => client.listReportTemplates()),
	);

	server.registerTool(
		"list_reports",
		{
			title: "List reports",
			description:
				"List the reports owned by the token owner (metadata only: each " +
				"report's id, name, filters, template id, and note — not the rendered " +
				"body), newest first, a page at a time. Fetch the rendered Markdown " +
				"of one with get_report.",
			inputSchema: {
				limit: z
					.number()
					.int()
					.min(1)
					.max(200)
					.optional()
					.describe("Max results (default 50)"),
				offset: z
					.number()
					.int()
					.min(0)
					.optional()
					.describe("Rows to skip for pagination"),
			},
		},
		({ limit, offset }) => run(() => client.listReports({ limit, offset })),
	);

	server.registerTool(
		"get_report",
		{
			title: "Get a report",
			description:
				"Get a report by id, including its rendered Markdown body, resolved " +
				"period, filters, template id, and free-form note. Get ids from " +
				"list_reports.",
			inputSchema: {
				id: z.string().describe("Report id from list_reports"),
			},
		},
		({ id }) => run(() => client.getReport(id)),
	);

	server.registerTool(
		"update_entry",
		{
			title: "Update a work entry",
			description:
				"Update fields of an existing work entry by id. Only the entry's author can " +
				"update it. Get ids from list_entries.",
			inputSchema: {
				id: z.string().describe("Work entry id"),
				projectId: z
					.string()
					.optional()
					.describe("Move to another project (same workspace)"),
				entryDate: localDateSchema
					.optional()
					.describe("New local date YYYY-MM-DD"),
				durationMinutes: z
					.number()
					.int()
					.positive()
					.optional()
					.describe("New duration"),
				description: z
					.string()
					.min(1)
					.max(2000)
					.optional()
					.describe("New description"),
				note: z
					.string()
					.max(10000)
					.nullable()
					.optional()
					.describe("New note (null clears)"),
				tags: z
					.array(tagSchema)
					.max(20)
					.optional()
					.describe("Replacement tags"),
				githubRefs: z
					.array(workEntryGithubRefSchema)
					.max(MAX_WORK_ENTRY_GITHUB_REFS)
					.optional()
					.describe(
						"Replacement GitHub issues and pull requests ([] removes them all); omit to keep them",
					),
				agentSessionIds: z
					.array(z.string().min(1))
					.max(MAX_LINKED_AGENT_SESSIONS)
					.optional()
					.describe(
						"Replacement linked agent sessions by id (from list_agent_sessions; " +
							"[] unlinks them all); omit to keep them. Your own sessions in " +
							"the entry's workspace only.",
					),
			},
		},
		({ id, ...patch }) => run(() => client.updateWorkEntry(id, patch)),
	);

	server.registerTool(
		"delete_entry",
		{
			title: "Delete a work entry",
			description:
				"Delete a work entry by id (e.g. a duplicate or mistaken log). Only " +
				"the entry's author can delete it. Get ids from list_entries.",
			inputSchema: {
				id: z.string().describe("Work entry id"),
			},
		},
		({ id }) =>
			run(async () => {
				await client.deleteWorkEntry(id);
				return { deleted: id };
			}),
	);

	server.registerTool(
		"create_report",
		{
			title: "Create a report",
			description:
				"Create a report: renders a template over the work entries selected " +
				"by the scope and period. Use list_report_templates for template ids. " +
				"When name is omitted the template's suggested name is adopted. " +
				"Returns the report including its rendered Markdown.",
			inputSchema: {
				templateId: z
					.string()
					.describe("Report template id from list_report_templates"),
				name: z
					.string()
					.max(100)
					.optional()
					.describe("Report name; omit to adopt the template's suggestion"),
				note: z
					.string()
					.max(20000)
					.optional()
					.describe("Free-form Markdown note appended to the report"),
				...reportScopeInputs,
			},
		},
		({ templateId, name, note, ...scope }) =>
			run(async () => {
				const filters = assembleReportFilters(scope);
				let reportName = name;
				let reportNote = note;
				// Name and note suggestions are independent (like the web compose
				// form): an explicit name must not discard a suggested note.
				if (!reportName || reportNote === undefined) {
					const preview = await client.previewReport({ templateId, filters });
					reportName ||= preview.suggestedName;
					reportNote ??= preview.suggestedNote || undefined;
				}
				if (!reportName) {
					// No name Liquid on the template: fall back to its display name,
					// like the CLI does.
					const templates = await client.listReportTemplates();
					reportName = templates.find(
						(template) => template.id === templateId,
					)?.name;
				}
				if (!reportName) {
					throw new Error("name is required for this template");
				}
				return client.createReport({
					name: reportName,
					templateId,
					filters,
					note: reportNote,
				});
			}),
	);

	server.registerTool(
		"preview_report",
		{
			title: "Preview a report",
			description:
				"Render a report from a template, scope, and period WITHOUT saving " +
				"it. Returns the rendered Markdown plus entry count, total minutes, " +
				"and the template's suggested name. Use it to iterate before " +
				"create_report.",
			inputSchema: {
				templateId: z
					.string()
					.describe("Report template id from list_report_templates"),
				name: z
					.string()
					.max(100)
					.optional()
					.describe("Report name to render with"),
				note: z
					.string()
					.max(20000)
					.optional()
					.describe("Free-form Markdown note to render with"),
				...reportScopeInputs,
			},
		},
		({ templateId, name, note, ...scope }) =>
			run(() =>
				client.previewReport({
					templateId,
					name,
					note,
					filters: assembleReportFilters(scope),
				}),
			),
	);

	server.registerTool(
		"update_report",
		{
			title: "Update a report",
			description:
				"Re-render an existing report with changed fields, appending a new " +
				"version. Omitted fields keep the report's current values; pass an " +
				"empty array to clear projectIds/userIds/tags. Only the report's " +
				"owner can update it. Get ids from list_reports.",
			inputSchema: {
				id: z.string().describe("Report id from list_reports"),
				templateId: z
					.string()
					.optional()
					.describe("Switch to another template"),
				allWorkspaces: z
					.boolean()
					.optional()
					.describe(
						"Switch the report to instance scope (all workspaces the token " +
							"owner belongs to); omitting workspaceId keeps the current scope",
					),
				name: z.string().max(100).optional().describe("New report name"),
				note: z
					.string()
					.max(20000)
					.optional()
					.describe("New note (empty string clears it)"),
				...reportScopeInputs,
			},
		},
		({ id, templateId, name, note, ...scope }) =>
			run(async () => {
				// The update wire is a full replace, so seed every field from the
				// current report and override with the provided args.
				const current = await client.getReport(id);
				return client.updateReport(id, {
					name: name ?? current.name,
					templateId: templateId ?? current.templateId,
					filters: assembleReportFilters(scope, current.filters),
					note: note === "" ? undefined : (note ?? current.note ?? undefined),
				});
			}),
	);

	server.registerTool(
		"list_report_recipients",
		{
			title: "List report recipients",
			description:
				"List who a report can be sent to (id, name, email): members of " +
				"every workspace the report covers, minus the token owner. Use it to " +
				"resolve names to the user ids send_report takes. Only the report's " +
				"owner can list them. Get ids from list_reports.",
			inputSchema: {
				id: z.string().describe("Report id from list_reports"),
			},
		},
		({ id }) => run(() => client.listReportRecipients(id)),
	);

	server.registerTool(
		"send_report",
		{
			title: "Send a report",
			description:
				"Send a report to teammates' inboxes and/or the token owner's own " +
				"inbox, like the web app's Send to. It delivers the report's current " +
				"version, which is immutable: later updates do not change what was " +
				"sent. Only the report's owner can send it, and recipients must come " +
				"from list_report_recipients. Pass at least one recipient or " +
				"sendToSelf. Returns how many teammates it was delivered to (the " +
				"self-copy is not counted).",
			inputSchema: {
				id: z.string().describe("Report id from list_reports"),
				recipientUserIds: z
					.array(z.string())
					.max(50)
					.optional()
					.describe("Recipient user ids from list_report_recipients"),
				sendToSelf: z
					.boolean()
					.optional()
					.describe("Also drop a copy into the token owner's own inbox"),
				message: z
					.string()
					.max(1000)
					.optional()
					.describe("Optional message shown to the recipients"),
			},
		},
		({ id, recipientUserIds, sendToSelf, message }) =>
			run(() =>
				client.sendReport(id, {
					recipientUserIds: recipientUserIds ?? [],
					sendToSelf: sendToSelf ?? false,
					message,
				}),
			),
	);

	server.registerTool(
		"list_report_sends",
		{
			title: "List report sends",
			description:
				"List a report's send history, newest first: one entry per " +
				"send_report call with its message, recipient names, recipient " +
				"count, and how many recipients have opened it. Self-copies are " +
				"not listed. Get ids from list_reports.",
			inputSchema: {
				id: z.string().describe("Report id from list_reports"),
			},
		},
		({ id }) => run(() => client.listReportSends(id)),
	);

	const messageId = z
		.string()
		.describe("Message id from list_messages (the item's id)");
	const reportContentId = z
		.string()
		.describe(
			"The report version's id: a message's reportContentId (from " +
				"list_messages or get_message) or a report's reportContentId " +
				"(from get_report)",
		);
	const reactionInputs = {
		reportContentId,
		emoji: reactionEmojiSchema.describe(
			'Reaction key, e.g. "+1" for a thumbs-up (not a glyph)',
		),
		commentId: z
			.string()
			.optional()
			.describe(
				"React to this comment (from get_report_discussion); omit to " +
					"react to the report body",
			),
	};
	const setReaction =
		(reacted: boolean) =>
		({
			reportContentId,
			emoji,
			commentId,
		}: {
			reportContentId: string;
			emoji: z.infer<typeof reactionEmojiSchema>;
			commentId?: string;
		}) =>
			run(() =>
				commentId === undefined
					? client.setReportReaction(reportContentId, emoji, reacted)
					: client.setReportCommentReaction(
							reportContentId,
							commentId,
							emoji,
							reacted,
						),
			);

	server.registerTool(
		"list_messages",
		{
			title: "List messages",
			description:
				"List the token owner's messages (reports sent to them, and the " +
				"ones they sent) in a folder, newest first. Metadata only — each " +
				"item's id, scope (received or sent), sender, report name and " +
				"period, read state, flags, and reportContentId (the key for the " +
				"report's discussion). Open one with get_message.",
			inputSchema: {
				folder: mailFolderSchema
					.optional()
					.describe("Folder to list; defaults to inbox"),
				limit: z
					.number()
					.int()
					.min(1)
					.max(200)
					.optional()
					.describe("Max results (default 50)"),
				offset: z
					.number()
					.int()
					.min(0)
					.optional()
					.describe("Rows to skip for pagination"),
			},
		},
		({ folder, limit, offset }) =>
			run(() => client.listInbox(folder, { limit, offset })),
	);

	server.registerTool(
		"get_message",
		{
			title: "Get a message",
			description:
				"Open a message by id: its metadata plus the delivered report's " +
				"rendered Markdown (frozen at send time) and reportContentId. A " +
				"sent message also lists its recipients. Reading it does not mark " +
				"it read; use set_message_read for that.",
			inputSchema: { id: messageId },
		},
		({ id }) => run(() => client.getInboxMessage(id)),
	);

	server.registerTool(
		"set_message_read",
		{
			title: "Mark a message read or unread",
			description:
				"Mark a received message read (read: true) or unread (read: " +
				"false). Repeating the call is harmless.",
			inputSchema: {
				id: messageId,
				read: z.boolean().describe("true marks it read, false unread"),
			},
		},
		({ id, read }) =>
			run(async () => {
				await client.updateMessage(id, { read });
				return { id, read };
			}),
	);

	server.registerTool(
		"set_message_flags",
		{
			title: "Star, archive, or trash a message",
			description:
				"Set a message's starred, archived, and/or trashed flags (e.g. " +
				"archived: true moves it to Archive; archived: false back to the " +
				"Inbox). Omitted flags are left unchanged; pass at least one. " +
				"Flags are the token owner's own and repeating the call is " +
				"harmless. A received message is addressed by its id; a sent " +
				"message (scope: sent) by its batchId, and the flags apply to the " +
				"whole send. Both come from list_messages.",
			inputSchema: {
				id: z
					.string()
					.describe(
						"The message's id from list_messages; for scope sent, its batchId",
					),
				scope: mailScopeSchema
					.optional()
					.describe(
						"The message's scope from list_messages; defaults to received",
					),
				starred: z.boolean().optional().describe("Star or unstar"),
				archived: z.boolean().optional().describe("Archive or unarchive"),
				trashed: z
					.boolean()
					.optional()
					.describe("Move to or restore from Trash"),
			},
		},
		({ id, scope = "received", starred, archived, trashed }) =>
			run(async () => {
				const flags = { starred, archived, trashed };
				await client.updateMessage(id, { scope, ...flags });
				return { id, scope, ...flags };
			}),
	);

	server.registerTool(
		"get_report_discussion",
		{
			title: "Get a report's discussion",
			description:
				"Get the discussion on a sent report version: reactions on the " +
				"report body and its comments (each with id, author, Markdown " +
				"body, editable — true when the token owner wrote it — and its own " +
				"reactions). Participants are the report's owner and that " +
				"version's recipients. shared is false for a never-sent version, " +
				"whose discussion cannot be written to.",
			inputSchema: { reportContentId },
		},
		({ reportContentId }) =>
			run(() => client.getReportDiscussion(reportContentId)),
	);

	server.registerTool(
		"add_report_comment",
		{
			title: "Comment on a report",
			description:
				"Post a Markdown comment on a sent report version's discussion as " +
				"the token owner. Only participants (the report's owner and that " +
				"version's recipients) can comment. Returns the comment.",
			inputSchema: {
				reportContentId,
				body: z.string().min(1).max(10000).describe("Comment body (Markdown)"),
			},
		},
		({ reportContentId, body }) =>
			run(() => client.addReportComment(reportContentId, body)),
	);

	server.registerTool(
		"update_report_comment",
		{
			title: "Edit a report comment",
			description:
				"Replace the body of a comment the token owner wrote. Get ids " +
				"from get_report_discussion.",
			inputSchema: {
				reportContentId,
				commentId: z.string().describe("Comment id"),
				body: z
					.string()
					.min(1)
					.max(10000)
					.describe("New comment body (Markdown)"),
			},
		},
		({ reportContentId, commentId, body }) =>
			run(() => client.updateReportComment(reportContentId, commentId, body)),
	);

	server.registerTool(
		"delete_report_comment",
		{
			title: "Delete a report comment",
			description:
				"Delete a comment the token owner wrote, with its reactions. Get " +
				"ids from get_report_discussion.",
			inputSchema: {
				reportContentId,
				commentId: z.string().describe("Comment id"),
			},
		},
		({ reportContentId, commentId }) =>
			run(async () => {
				await client.deleteReportComment(reportContentId, commentId);
				return { deleted: commentId };
			}),
	);

	server.registerTool(
		"add_report_reaction",
		{
			title: "React to a report",
			description:
				"Add the token owner's reaction to a sent report version's body, " +
				"or to one of its comments. Idempotent: adding a reaction that is " +
				"already there keeps it. Only participants can react. Returns the " +
				"target's reaction summary.",
			inputSchema: reactionInputs,
		},
		setReaction(true),
	);

	server.registerTool(
		"remove_report_reaction",
		{
			title: "Remove a report reaction",
			description:
				"Remove the token owner's reaction from a report version's body " +
				"or one of its comments. Idempotent: removing an absent reaction " +
				"is a no-op. Returns the target's reaction summary.",
			inputSchema: reactionInputs,
		},
		setReaction(false),
	);

	server.registerTool(
		"search",
		{
			title: "Search",
			description:
				"Search the token owner's visible work entries and reports by text. " +
				"Returns matching work entries in full and matching reports as " +
				"id/name pairs.",
			inputSchema: {
				q: z.string().min(1).max(100).describe("Search text"),
			},
		},
		({ q }) => run(() => client.search(q)),
	);
}
