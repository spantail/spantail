import { parseArgs } from "node:util";

import type { AgentSession, AgentSessionProduct } from "@spantail/core";
import {
	agentSessionProductSchema,
	aiAgentDisplayName,
	formatDuration,
	localDateSchema,
} from "@spantail/core";

import { createClient, requireConnection } from "../client";
import type { CliContext } from "../context";
import { UsageError } from "../errors";
import { formatTable, truncate } from "../output";
import {
	requireWorkspaceSlug,
	resolveProject,
	resolveWorkspace,
} from "../resolve";

const DEFAULT_LIMIT = 20;

const USAGE = `Usage: spantail sessions list [options]

Lists agent sessions, most recently active first: a workspace's sessions you
can read, or your own in Other (--other). The ID column is the input to
\`spantail log --session\` and \`spantail entries edit --session\`. A quantity
the agent did not report shows as "unknown", never 0.

Options:
  --workspace <slug>   Workspace (default: the configured default workspace)
  --other              Your own sessions in Other instead of a workspace's
  --project <slug>     Only this project's sessions
  --agent <id>         Only this agent's sessions (ids from \`spantail agents list\`)
  --product <name>     Only this product's sessions: claude_code or codex
  --bot <name>         Only the sessions a bot ran, by the name it claimed
  --from <YYYY-MM-DD>  Only sessions started on or after this date
  --to <YYYY-MM-DD>    Only sessions started on or before this date
  --limit <n>          Maximum sessions to show (default: ${DEFAULT_LIMIT}, max: 200)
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
			workspace: { type: "string" },
			other: { type: "boolean" },
			project: { type: "string" },
			agent: { type: "string" },
			product: { type: "string" },
			bot: { type: "string" },
			from: { type: "string" },
			to: { type: "string" },
			limit: { type: "string" },
			offset: { type: "string" },
			help: { type: "boolean", short: "h" },
		},
	});
	if (values.help) {
		ctx.stdout.write(USAGE);
		return 0;
	}
	if (values.other && values.workspace !== undefined) {
		throw new UsageError("--workspace and --other are mutually exclusive");
	}
	if (values.other && values.project !== undefined) {
		throw new UsageError("sessions in Other have no project; drop --project");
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
	const limit = integerFlag("limit", values.limit, DEFAULT_LIMIT, 1, 200);
	const offset = integerFlag("offset", values.offset, 0, 0);

	const client = createClient(ctx, requireConnection(ctx));
	const filters = {
		agentId: values.agent,
		product,
		botName: values.bot,
		from: values.from,
		to: values.to,
		limit,
		offset,
	};
	let sessions: AgentSession[];
	// Sessions reference projects by id; the table shows slugs.
	let slugById = new Map<string, string>();
	if (values.other) {
		sessions = await client.listAgentSessions({
			...filters,
			destination: "other",
		});
	} else {
		const workspace = await resolveWorkspace(
			client,
			requireWorkspaceSlug(ctx, values.workspace),
		);
		const projectId = values.project
			? (await resolveProject(client, workspace, values.project)).id
			: undefined;
		const projects = await client.listProjects(workspace.id);
		slugById = new Map(projects.map((p) => [p.id, p.slug]));
		sessions = await client.listAgentSessions({
			...filters,
			workspaceId: workspace.id,
			projectId,
		});
	}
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

function integerFlag(
	name: string,
	value: string | undefined,
	fallback: number,
	min: number,
	max = Number.MAX_SAFE_INTEGER,
): number {
	if (value === undefined) return fallback;
	const n = Number(value);
	if (!Number.isInteger(n) || n < min || n > max) {
		throw new UsageError(`invalid --${name} "${value}"`);
	}
	return n;
}
