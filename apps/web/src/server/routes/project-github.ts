import {
	type AgentSessionTokenTotals,
	agentSessionTokenTotals,
	type GithubItemFacts,
	type ProjectGithubItem,
	parseGithubRef,
	projectGithubItemQuerySchema,
	projectGithubQuerySchema,
	resolveUserTimezone,
	todayInTimezone,
} from "@spantail/core";
import {
	type AgentSessionRow,
	type GithubItemRow,
	getProjectById,
	listAgentSessionsWithRefs,
	listAiAgentSummaries,
	listGithubItems,
	listProjectGithubRefEntries,
	listProjectGithubWork,
	withGithubRefs,
} from "@spantail/db";
import type { Context } from "hono";
import { Hono } from "hono";

import { AppError } from "../lib/errors";
import { fillGithubItems } from "../lib/github/items";
import { requireWorkspaceAccess, resolveEntryAccess } from "../lib/permissions";
import { validate } from "../lib/validate";
import { requireScope } from "../middleware/auth";
import type { AppEnv } from "../types";
import { serializeAgentSessions } from "./agent-sessions";

/** (repo, number) as one key; the full name is lowercased, as stored. */
const keyOf = (repo: string, number: number) =>
	`${repo.toLowerCase()}#${number}`;

/** The issues and pull requests a session names, as keys. */
function sessionKeys(session: AgentSessionRow): string[] {
	// Refs differing only in case name one item: counted once.
	return [
		...new Set(
			(session.refs ?? []).flatMap((ref) => {
				const parsed = parseGithubRef(ref);
				return parsed ? [keyOf(parsed.fullName, parsed.number)] : [];
			}),
		),
	];
}

/**
 * The project, the caller's read access in its workspace, and their
 * timezone. A workspace member may open any project page; what they read
 * there follows their entry access.
 */
async function resolveProject(c: Context<AppEnv>) {
	const { user } = requireScope(c, "read");
	const project = await getProjectById(c.var.db, c.req.param("id") ?? "");
	if (!project) throw new AppError("not_found", "Project not found");
	const { membership } = await requireWorkspaceAccess(c, project.workspaceId);
	return {
		project,
		access: resolveEntryAccess(project.workspaceId, membership, user.id),
		timezone: resolveUserTimezone(user.timezone),
	};
}

/** GitHub's facts for the keys: cached ones, the rest fetched once. */
async function itemFacts(
	c: Context<AppEnv>,
	refs: { repo: string; number: number }[],
): Promise<Map<string, GithubItemFacts>> {
	const cached = await listGithubItems(c.var.db, refs);
	const known = new Set(
		cached.map((row) => keyOf(row.repoFullName, row.number)),
	);
	const filled = await fillGithubItems(
		c.env.BETTER_AUTH_SECRET,
		c.var.db,
		refs.filter((ref) => !known.has(keyOf(ref.repo, ref.number))),
	);
	return new Map(
		[...cached, ...filled].map((row: GithubItemRow) => [
			keyOf(row.repoFullName, row.number),
			{ kind: row.kind, title: row.title, state: row.state },
		]),
	);
}

/**
 * A project's GitHub issues and pull requests (docs/data-model.md, Domain:
 * GitHub integration): what its work entries and agent sessions point at,
 * with the work time and each agent's tokens on each — never added up
 * across agents — over what the caller may read.
 */
export const projectGithubRoutes = new Hono<AppEnv>()
	.get("/:id/github", async (c) => {
		const query = validate(projectGithubQuerySchema, c.req.query());
		const { project, access, timezone } = await resolveProject(c);
		const [work, sessions] = await Promise.all([
			listProjectGithubWork(c.var.db, {
				workspaceId: project.workspaceId,
				projectId: project.id,
				access,
			}),
			listAgentSessionsWithRefs(c.var.db, {
				scope: { kind: "workspace", workspaceId: project.workspaceId, access },
				projectId: project.id,
				timezone,
			}),
		]);

		// What the period lists: the matching work entries (bots log none) and
		// sessions of the period, each on its own day.
		const inPeriod = (date: string) => date >= query.from && date <= query.to;
		const last = new Map<string, string>();
		const touch = (key: string, date: string) => {
			if ((last.get(key) ?? "") < date) last.set(key, date);
		};
		if (!query.botName) {
			for (const row of work) {
				if (
					inPeriod(row.entryDate) &&
					(!query.userId || row.userId === query.userId)
				)
					touch(keyOf(row.repo, row.number), row.entryDate);
			}
		}
		for (const session of sessions) {
			const day = todayInTimezone(timezone, session.startedAt);
			if (
				inPeriod(day) &&
				(!query.userId || session.userId === query.userId) &&
				(!query.botName || session.claimedBotName === query.botName)
			) {
				for (const key of sessionKeys(session)) touch(key, day);
			}
		}

		// Each listed one's whole total in the project, any date and member.
		const minutes = new Map<string, number>();
		for (const row of work) {
			const key = keyOf(row.repo, row.number);
			if (last.has(key))
				minutes.set(key, (minutes.get(key) ?? 0) + row.durationMinutes);
		}
		interface AgentAcc {
			userId: string | null;
			tokens: AgentSessionTokenTotals | null;
			partlyUnknown: boolean;
		}
		const byAgent = new Map<string, Map<string, AgentAcc>>();
		for (const session of sessions) {
			if (!session.agentId) continue;
			for (const key of sessionKeys(session)) {
				if (!last.has(key)) continue;
				const agents = byAgent.get(key) ?? new Map<string, AgentAcc>();
				byAgent.set(key, agents);
				const acc = agents.get(session.agentId) ?? {
					userId: session.userId,
					tokens: null,
					partlyUnknown: false,
				};
				agents.set(session.agentId, acc);
				const totals = agentSessionTokenTotals(session.usage);
				if (!totals) {
					acc.partlyUnknown = true;
					continue;
				}
				acc.tokens ??= {
					inputTokens: 0,
					outputTokens: 0,
					cacheReadTokens: 0,
					cacheCreationTokens: 0,
					totalTokens: 0,
				};
				acc.tokens.inputTokens += totals.inputTokens;
				acc.tokens.outputTokens += totals.outputTokens;
				acc.tokens.cacheReadTokens += totals.cacheReadTokens;
				acc.tokens.cacheCreationTokens += totals.cacheCreationTokens;
				acc.tokens.totalTokens += totals.totalTokens;
			}
		}
		const summaries = await listAiAgentSummaries(
			c.var.db,
			[...byAgent.values()].flatMap((agents) => [...agents.keys()]),
		);

		const refs = [...last.keys()].map((key) => {
			const at = key.lastIndexOf("#");
			return { repo: key.slice(0, at), number: Number(key.slice(at + 1)) };
		});
		const facts = await itemFacts(c, refs);
		const items: ProjectGithubItem[] = refs.map(({ repo, number }) => {
			const key = keyOf(repo, number);
			const headline = (acc: AgentAcc) =>
				acc.tokens ? acc.tokens.inputTokens + acc.tokens.outputTokens : -1;
			return {
				repo,
				number,
				item: facts.get(key) ?? null,
				lastActivityDate: last.get(key) as string,
				workMinutes: minutes.get(key) ?? null,
				agents: [...(byAgent.get(key) ?? [])]
					.flatMap(([agentId, acc]) => {
						const agent = summaries.get(agentId);
						return agent ? [{ agent, ...acc }] : [];
					})
					.sort((a, b) => headline(b) - headline(a))
					.map(({ agent, userId, tokens, partlyUnknown }) => ({
						agent,
						userId,
						tokens,
						// Partly unknown only when some usage is known.
						partlyUnknown: tokens !== null && partlyUnknown,
					})),
			};
		});
		// Most recently worked on first; on the same day, more work time first.
		items.sort(
			(a, b) =>
				b.lastActivityDate.localeCompare(a.lastActivityDate) ||
				(b.workMinutes ?? 0) - (a.workMinutes ?? 0),
		);
		return c.json(items);
	})
	// One issue or pull request: the project's readable work entries and
	// sessions on it, any date and member — what its panel shows.
	.get("/:id/github/item", async (c) => {
		const query = validate(projectGithubItemQuerySchema, c.req.query());
		const { project, access, timezone } = await resolveProject(c);
		const key = keyOf(query.repo, query.number);
		const [entries, sessions] = await Promise.all([
			listProjectGithubRefEntries(c.var.db, {
				workspaceId: project.workspaceId,
				projectId: project.id,
				access,
				repo: query.repo,
				number: query.number,
			}),
			listAgentSessionsWithRefs(c.var.db, {
				scope: { kind: "workspace", workspaceId: project.workspaceId, access },
				projectId: project.id,
				timezone,
			}),
		]);
		const onItem = sessions.filter((session) =>
			sessionKeys(session).includes(key),
		);
		// Only an item the caller can read activity on: GitHub's facts about
		// anything else (another project's, another workspace's) stay hidden.
		if (entries.length === 0 && onItem.length === 0) {
			throw new AppError("not_found", "Issue or pull request not found");
		}
		const facts = await itemFacts(c, [
			{ repo: query.repo.toLowerCase(), number: query.number },
		]);
		return c.json({
			repo: query.repo.toLowerCase(),
			number: query.number,
			item: facts.get(key) ?? null,
			workEntries: await withGithubRefs(c.var.db, entries),
			agentSessions: await serializeAgentSessions(c, onItem),
		});
	});
