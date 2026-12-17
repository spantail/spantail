import { parseArgs } from "node:util";
import { createClient, requireConnection } from "../client";
import type { CliContext } from "../context";
import { integerFlag, UsageError } from "../errors";
import { formatTable, truncate } from "../output";
import {
	requireWorkspaceSlug,
	resolveProject,
	resolveWorkspace,
} from "../resolve";
import type {
	AgentSession,
	AgentSessionGroupKey,
	AgentSessionProduct,
	AgentSessionSummary,
	ListAgentSessionsQueryData,
} from "../web/core";
import {
	agentSessionGroupKeys,
	agentSessionProductSchema,
	aiAgentDisplayName,
	formatDuration,
	localDateSchema,
	MAX_SUMMARY_GROUP_KEYS,
} from "../web/core";
import type { SpantailClient } from "../web/sdk";

const DEFAULT_LIMIT = 20;

// The filter options list and summary share.
const FILTER_HELP = `  --workspace <slug>   Workspace (default: the configured default workspace)
  --other              Your own sessions in Other instead of a workspace's
  --project <slug>     Only this project's sessions
  --agent <id>         Only this agent's sessions (ids from \`spantail agents list\`)
  --product <name>     Only this product's sessions: claude_code or codex
  --bot <name>         Only the sessions a bot ran, by the name it claimed
  --from <YYYY-MM-DD>  Only sessions started on or after this date
  --to <YYYY-MM-DD>    Only sessions started on or before this date
`;

const FILTER_OPTIONS = {
	workspace: { type: "string" },
	other: { type: "boolean" },
	project: { type: "string" },
	agent: { type: "string" },
	product: { type: "string" },
	bot: { type: "string" },
	from: { type: "string" },
	to: { type: "string" },
	help: { type: "boolean", short: "h" },
} as const;

type FilterValues = {
	workspace?: string;
	other?: boolean;
	project?: string;
	agent?: string;
	product?: string;
	bot?: string;
	from?: string;
	to?: string;
};

/**
 * The API filters for the flags, and the project slugs to show for ids. A
 * workspace's sessions by default; with `other`, the caller's own in Other;
 * with `mine`, all the caller's own (summary only).
 */
async function resolveFilters(
	client: SpantailClient,
	ctx: CliContext,
	values: FilterValues,
	mine = false,
): Promise<{
	query: Omit<ListAgentSessionsQueryData, "limit" | "offset">;
	slugById: Map<string, string>;
}> {
	if ((values.other || mine) && values.workspace !== undefined) {
		throw new UsageError(
			"--workspace cannot be combined with --other or --mine",
		);
	}
	if (values.other && mine) {
		throw new UsageError("--other and --mine are mutually exclusive");
	}
	if ((values.other || mine) && values.project !== undefined) {
		throw new UsageError("--project needs a workspace; drop --other or --mine");
	}
	for (const flag of ["from", "to"] as const) {
		const value = values[flag];
		if (value && !localDateSchema.safeParse(value).success) {
			throw new UsageError(`invalid --${flag} "${value}"; use YYYY-MM-DD`);
		}
	}
	let product: AgentSessionProduct | undefined;
	if (values.product !== undefined) {
		const parsed = agentSessionProductSchema.safeParse(values.product);
		if (!parsed.success) {
			throw new UsageError(
				`invalid --product "${values.product}"; use claude_code or codex`,
			);
		}
		product = parsed.data;
	}
	const common = {
		agentId: values.agent,
		product,
		botName: values.bot,
		from: values.from,
		to: values.to,
	};
	if (values.other) {
		return {
			query: { ...common, destination: "other" },
			slugById: new Map(),
		};
	}
	if (mine) {
		return { query: { ...common, scope: "mine" }, slugById: new Map() };
	}
	const workspace = await resolveWorkspace(
		client,
		requireWorkspaceSlug(ctx, values.workspace),
	);
	const projectId = values.project
		? (await resolveProject(client, workspace, values.project)).id
		: undefined;
	// Sessions reference projects by id; the tables show slugs.
	const projects = await client.listProjects(workspace.id);
	return {
		query: { ...common, workspaceId: workspace.id, projectId },
		slugById: new Map(projects.map((p) => [p.id, p.slug])),
	};
}

const USAGE = `Usage: spantail sessions list [options]

Lists agent sessions, most recently active first: a workspace's sessions you
can read, or your own in Other (--other). The ID column is the input to
\`spantail log --session\` and \`spantail entries edit --session\`. A quantity
the agent did not report shows as "unknown", never 0.

Options:
${FILTER_HELP}  --limit <n>          Maximum sessions to show (default: ${DEFAULT_LIMIT}, max: 200)
  --offset <n>         Sessions to skip, for the next page
  -h, --help           Show this help
`;

export async function sessionsList(
	args: string[],
	ctx: CliContext,
): Promise<number> {
	const { values } = parseArgs({
		args,
		options: {
			...FILTER_OPTIONS,
			limit: { type: "string" },
			offset: { type: "string" },
		},
	});
	if (values.help) {
		ctx.stdout.write(USAGE);
		return 0;
	}
	const limit = integerFlag("limit", values.limit, DEFAULT_LIMIT, 1, 200);
	const offset = integerFlag("offset", values.offset, 0, 0);

	const client = createClient(ctx, requireConnection(ctx));
	const { query, slugById } = await resolveFilters(client, ctx, values);
	const sessions = await client.listAgentSessions({ ...query, limit, offset });
	if (sessions.length === 0) {
		ctx.stderr.write("No sessions found.\n");
		return 0;
	}

	ctx.stdout.write(
		`${formatTable(
			[
				"STARTED",
				"AGENT",
				"BOT",
				"PROJECT",
				"TITLE",
				"AGENT TIME",
				"TOKENS (IN/OUT)",
				"ID",
			],
			sessions.map((session) => [
				session.startedAt,
				session.agent ? aiAgentDisplayName(session.agent) : session.product,
				session.botName ?? "",
				session.projectId
					? (slugById.get(session.projectId) ?? session.projectId)
					: "",
				truncate(session.title ?? "", 50),
				session.agentTimeMs === null
					? "unknown"
					: formatDuration(Math.round(session.agentTimeMs / 60_000)),
				tokens(session),
				session.id,
			]),
		)}\n`,
	);
	ctx.stderr.write(
		sessions.length === limit
			? `${sessions.length} sessions; more may follow with --offset ${offset + limit}\n`
			: `${sessions.length} sessions\n`,
	);
	return 0;
}

const CALLS_USAGE = `Usage: spantail sessions calls <id> [options]

Lists the model calls of one agent session, oldest first, its subagents' among
them. Their tokens add up to the session's; reasoning tokens are part of the
output tokens. A fact the agent did not report shows as "unknown", never 0.
FIRST CHUNK is the time to the first part of the response, which Claude Code and
Codex measure differently: do not compare it between them.

Options:
  --limit <n>          Maximum calls to show (default: ${DEFAULT_LIMIT}, max: 1000)
  --offset <n>         Calls to skip, for the next page
  -h, --help           Show this help
`;

export async function sessionsCalls(
	args: string[],
	ctx: CliContext,
): Promise<number> {
	const { values, positionals } = parseArgs({
		args,
		allowPositionals: true,
		options: {
			limit: { type: "string" },
			offset: { type: "string" },
			help: { type: "boolean", short: "h" },
		},
	});
	if (values.help) {
		ctx.stdout.write(CALLS_USAGE);
		return 0;
	}
	const [id, ...extra] = positionals;
	if (!id || extra.length > 0) {
		throw new UsageError("usage: spantail sessions calls <id>");
	}
	const limit = integerFlag("limit", values.limit, DEFAULT_LIMIT, 1, 1000);
	const offset = integerFlag("offset", values.offset, 0, 0);

	const client = createClient(ctx, requireConnection(ctx));
	const calls = await client.listAgentSessionCalls(id, { limit, offset });
	if (calls.length === 0) {
		ctx.stderr.write("No calls found.\n");
		return 0;
	}
	const known = (value: string | number | null) =>
		value === null ? "unknown" : String(value);
	const milliseconds = (value: number | null) =>
		value === null ? "unknown" : `${value}ms`;
	ctx.stdout.write(
		`${formatTable(
			[
				"TIME",
				"MODEL",
				"TOKENS (IN/OUT)",
				"CACHE (READ/WRITE)",
				"REASONING",
				"EFFORT",
				"TIER",
				"SPEED",
				"DURATION",
				"FIRST CHUNK",
				"SUBAGENT",
				"REQUEST ID",
			],
			calls.map((call) => [
				call.timestamp,
				call.model,
				`${call.inputTokens}/${call.outputTokens}`,
				`${call.cacheReadTokens}/${call.cacheCreationTokens}`,
				known(call.reasoningOutputTokens),
				known(call.effort),
				known(call.serviceTier),
				known(call.speed),
				milliseconds(call.durationMs),
				milliseconds(call.timeToFirstChunkMs),
				// Null is the session itself, not an unknown.
				call.subagentId ?? "",
				known(call.requestId),
			]),
		)}\n`,
	);
	ctx.stderr.write(
		calls.length === limit
			? `${calls.length} calls; more may follow with --offset ${offset + limit}\n`
			: `${calls.length} calls\n`,
	);
	return 0;
}

const SUMMARY_USAGE = `Usage: spantail sessions summary [options]

Summarizes agent sessions, grouped by up to four keys: per group, how many
sessions, their agent time, and per agent its tokens. Tokens are never added up
across agents. A quantity the agent did not report is not counted as 0: the
UNKNOWN columns say how many sessions left it unknown.

Options:
${FILTER_HELP}  --mine               All your own sessions: Other and every workspace
  --group-by <keys>    Comma-separated: agent, product, date, workspace, project,
                       user, bot (at most four; none: one group)
  -h, --help           Show this help
`;

export async function sessionsSummary(
	args: string[],
	ctx: CliContext,
): Promise<number> {
	const { values } = parseArgs({
		args,
		options: {
			...FILTER_OPTIONS,
			mine: { type: "boolean" },
			"group-by": { type: "string" },
		},
	});
	if (values.help) {
		ctx.stdout.write(SUMMARY_USAGE);
		return 0;
	}
	const groupBy = (values["group-by"]?.split(",") ?? []).map((key) => {
		const parsed = agentSessionGroupKeys.find((k) => k === key.trim());
		if (!parsed) {
			throw new UsageError(
				`invalid --group-by key "${key}"; use ${agentSessionGroupKeys.join(", ")}`,
			);
		}
		return parsed;
	});
	if (
		groupBy.length > MAX_SUMMARY_GROUP_KEYS ||
		new Set(groupBy).size !== groupBy.length
	) {
		throw new UsageError("--group-by takes up to four different keys");
	}

	const client = createClient(ctx, requireConnection(ctx));
	const { query, slugById } = await resolveFilters(
		client,
		ctx,
		values,
		values.mine,
	);
	const summary = await client.getAgentSessionSummary({ ...query, groupBy });
	if (summary.groups.length === 0) {
		ctx.stderr.write("No sessions found.\n");
		return 0;
	}
	const agentName = (id: string | null) => {
		const agent = summary.agents.find((a) => a.id === id);
		return agent ? aiAgentDisplayName(agent) : "(no agent)";
	};
	ctx.stdout.write(
		`${formatTable(
			[
				...groupBy.map((key) => key.toUpperCase()),
				"AGENT",
				"SESSIONS",
				"AGENT TIME",
				"TOKENS (IN/OUT)",
				"UNKNOWN TIME",
				"UNKNOWN TOKENS",
			],
			summary.groups.flatMap((group) =>
				group.byAgent.map((row) => [
					...groupBy.map((key) => keyCell(group.key, key, slugById)),
					agentName(row.agentId),
					String(row.sessionCount),
					row.agentTimeMs === null
						? "unknown"
						: formatDuration(Math.round(row.agentTimeMs / 60_000)),
					row.tokens
						? `${row.tokens.inputTokens}/${row.tokens.outputTokens}`
						: "unknown",
					String(row.unknownAgentTimeCount),
					String(row.unknownTokensCount),
				]),
			),
		)}\n`,
	);
	return 0;
}

/** A group's value for one key, as the summary table shows it. */
function keyCell(
	key: AgentSessionSummary["groups"][number]["key"],
	by: AgentSessionGroupKey,
	slugById: Map<string, string>,
): string {
	if (by === "agent") return key.agentId ?? "";
	if (by === "product") return key.product ?? "";
	if (by === "date") return key.date ?? "";
	if (by === "workspace") return key.workspaceId ?? "(Other)";
	if (by === "project")
		return key.projectId
			? (slugById.get(key.projectId) ?? key.projectId)
			: "(no project)";
	if (by === "user") return key.userId ?? "";
	return key.botName ?? "";
}

const AGENTS_USAGE = `Usage: spantail agents list

Lists your agents — each registered from one of your AI provider accounts for
one product — with the name built from it or the one you gave it. The ID column
is the input to \`spantail sessions list --agent\`.
`;

export async function agentsList(
	args: string[],
	ctx: CliContext,
): Promise<number> {
	const { values } = parseArgs({
		args,
		options: { help: { type: "boolean", short: "h" } },
	});
	if (values.help) {
		ctx.stdout.write(AGENTS_USAGE);
		return 0;
	}
	const client = createClient(ctx, requireConnection(ctx));
	const agents = await client.listAiAgents();
	if (agents.length === 0) {
		ctx.stderr.write("No agents yet.\n");
		return 0;
	}
	ctx.stdout.write(
		`${formatTable(
			["NAME", "PRODUCT", "KIND", "ID"],
			agents.map((agent) => [
				aiAgentDisplayName(agent),
				agent.product,
				agent.kind,
				agent.id,
			]),
		)}\n`,
	);
	return 0;
}

/** A session's input and output tokens over its models, or "unknown". */
function tokens(session: AgentSession): string {
	if (!session.usage) return "unknown";
	const sum = (key: "inputTokens" | "outputTokens") =>
		session.usage?.reduce((acc, model) => acc + model[key], 0) ?? 0;
	return `${sum("inputTokens")}/${sum("outputTokens")}`;
}
