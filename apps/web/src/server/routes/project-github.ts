import {
	addTokensByAgent,
	agentSessionTokenTotals,
	githubItemKey,
	type ProjectGithubItem,
	parseGithubRef,
	projectGithubItemQuerySchema,
	projectGithubQuerySchema,
	resolveUserTimezone,
	type TokensByAgent,
	todayInTimezone,
	type UnlinkGithubItemResult,
	workspaceGithubItemQuerySchema,
	workspaceGithubQuerySchema,
} from "@spantail/core";
import {
	type AgentSessionRow,
	type EntryAccessScope,
	type GithubWorkRow,
	getProjectById,
	listAgentSessionsWithRefs,
	listGithubRefEntries,
	listGithubWork,
	unlinkOwnGithubItem,
	withGithubRefs,
} from "@spantail/db";
import type { Context } from "hono";
import { Hono } from "hono";

import { AppError } from "../lib/errors";
import { githubFactsInWorkspace } from "../lib/github/items";
import {
	credentialSelectionRef,
	requireWorkspaceAccess,
	resolveEntryAccess,
} from "../lib/permissions";
import { validate } from "../lib/validate";
import { requireScope } from "../middleware/auth";
import type { AppEnv } from "../types";
import { serializeAgentSessions } from "./agent-sessions";

/** The issues and pull requests a session names, as keys. */
function sessionKeys(session: AgentSessionRow): string[] {
	// Refs differing only in case name one item: counted once.
	return [
		...new Set(
			(session.refs ?? []).flatMap((ref) => {
				const parsed = parseGithubRef(ref);
				return parsed ? [githubItemKey(parsed.fullName, parsed.number)] : [];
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
		access: resolveEntryAccess(c, project.workspaceId, membership),
		timezone: resolveUserTimezone(user.timezone),
	};
}

/**
 * The issues and pull requests the given work entries and sessions point at
 * (docs/data-model.md, Domain: GitHub integration), newest activity first.
 * The period and the filter pick which are listed; each listed one's work
 * time and tokens (per agent, never added up across agents) are its total
 * over every given row, any date.
 */
async function githubItemList(
	c: Context<AppEnv>,
	{
		workspaceId,
		work,
		sessions,
		timezone,
		query,
	}: {
		workspaceId: string;
		work: GithubWorkRow[];
		sessions: AgentSessionRow[];
		timezone: string;
		query: { from: string; to: string; userId?: string; botName?: string };
	},
): Promise<ProjectGithubItem[]> {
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
				touch(githubItemKey(row.repo, row.number), row.entryDate);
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

	// Each listed one's total over every row, any date.
	const minutes = new Map<string, number>();
	for (const row of work) {
		const key = githubItemKey(row.repo, row.number);
		if (last.has(key))
			minutes.set(key, (minutes.get(key) ?? 0) + row.durationMinutes);
	}
	// Tokens per agent, never added up across agents; unknown usage
	// counted, not added as 0.
	const tokens = new Map<string, { known: TokensByAgent; unknown: number }>();
	for (const session of sessions) {
		for (const key of sessionKeys(session)) {
			if (!last.has(key)) continue;
			const acc = tokens.get(key) ?? { known: [], unknown: 0 };
			tokens.set(key, acc);
			const totals = agentSessionTokenTotals(session.usage);
			if (totals) addTokensByAgent(acc.known, session.agentId, totals);
			else acc.unknown += 1;
		}
	}

	const refs = [...last.keys()].map((key) => {
		const at = key.lastIndexOf("#");
		return { repo: key.slice(0, at), number: Number(key.slice(at + 1)) };
	});
	const facts = await githubFactsInWorkspace(
		c.env.BETTER_AUTH_SECRET,
		c.var.db,
		workspaceId,
		refs,
	);
	const items: ProjectGithubItem[] = refs.map(({ repo, number }) => {
		const key = githubItemKey(repo, number);
		return {
			repo,
			number,
			item: facts.get(key) ?? null,
			lastActivityDate: last.get(key) as string,
			workMinutes: minutes.get(key) ?? null,
			tokensByAgent: tokens.get(key)?.known ?? [],
			unknownSessions: tokens.get(key)?.unknown ?? 0,
		};
	});
	// Most recently worked on first; on the same day, more work time first.
	items.sort(
		(a, b) =>
			b.lastActivityDate.localeCompare(a.lastActivityDate) ||
			(b.workMinutes ?? 0) - (a.workMinutes ?? 0),
	);
	return items;
}

/**
 * One issue or pull request in full: the readable work entries and sessions
 * on it in the scope (a workspace, optionally one project's and one
 * member's), any date. Not found unless the caller can read activity on it
 * there, so GitHub's facts about anything else stay hidden.
 */
async function githubItemDetail(
	c: Context<AppEnv>,
	scope: {
		workspaceId: string;
		projectId?: string;
		userId?: string;
		access: EntryAccessScope;
		timezone: string;
		repo: string;
		number: number;
	},
) {
	const { workspaceId, projectId, userId, access, timezone } = scope;
	const repo = scope.repo.toLowerCase();
	const key = githubItemKey(repo, scope.number);
	const [entries, sessions] = await Promise.all([
		listGithubRefEntries(c.var.db, {
			workspaceId,
			projectId,
			userId,
			access,
			repo,
			number: scope.number,
		}),
		listAgentSessionsWithRefs(c.var.db, {
			scope: { kind: "workspace", workspaceId, access },
			projectId,
			userId,
			timezone,
		}),
	]);
	const onItem = sessions.filter((session) =>
		sessionKeys(session).includes(key),
	);
	if (entries.length === 0 && onItem.length === 0) {
		throw new AppError("not_found", "Issue or pull request not found");
	}
	const facts = await githubFactsInWorkspace(
		c.env.BETTER_AUTH_SECRET,
		c.var.db,
		workspaceId,
		[{ repo, number: scope.number }],
	);
	return {
		repo,
		number: scope.number,
		item: facts.get(key) ?? null,
		workEntries: await withGithubRefs(c.var.db, entries),
		agentSessions: await serializeAgentSessions(c, onItem),
	};
}

/**
 * A workspace's GitHub issues and pull requests, optionally one project's
 * and one member's: the list and every total cover just that scope (any
 * date), over what the caller may read.
 */
export const workspaceGithubRoutes = new Hono<AppEnv>()
	.get("/:id/github-items", async (c) => {
		const { user } = requireScope(c, "read");
		const query = validate(workspaceGithubQuerySchema, c.req.query());
		const { workspace, membership } = await requireWorkspaceAccess(
			c,
			c.req.param("id"),
		);
		const access = resolveEntryAccess(c, workspace.id, membership);
		const timezone = resolveUserTimezone(user.timezone);
		const [work, sessions] = await Promise.all([
			listGithubWork(c.var.db, {
				workspaceId: workspace.id,
				projectId: query.projectId,
				userId: query.userId,
				access,
			}),
			listAgentSessionsWithRefs(c.var.db, {
				scope: { kind: "workspace", workspaceId: workspace.id, access },
				projectId: query.projectId,
				userId: query.userId,
				timezone,
			}),
		]);
		return c.json(
			await githubItemList(c, {
				workspaceId: workspace.id,
				work,
				sessions,
				timezone,
				query,
			}),
		);
	})
	// One issue or pull request: the readable work entries and sessions on it
	// in the workspace (optionally one project's and one member's), any date.
	.get("/:id/github-items/:owner/:name/:number", async (c) => {
		const { user } = requireScope(c, "read");
		const query = validate(workspaceGithubItemQuerySchema, {
			...c.req.query(),
			repo: `${c.req.param("owner")}/${c.req.param("name")}`,
			number: c.req.param("number"),
		});
		const { workspace, membership } = await requireWorkspaceAccess(
			c,
			c.req.param("id"),
		);
		return c.json(
			await githubItemDetail(c, {
				workspaceId: workspace.id,
				projectId: query.projectId,
				userId: query.userId,
				access: resolveEntryAccess(c, workspace.id, membership),
				timezone: resolveUserTimezone(user.timezone),
				repo: query.repo,
				number: query.number,
			}),
		);
	})
	// Removes the caller's own link to one issue or pull request anywhere in
	// the workspace: it comes off their work entries and sessions there, while
	// the item, everyone else's links, and the entries and sessions themselves
	// stay. Nothing to unlink is not an error.
	.post("/:id/github-items/:owner/:name/:number/unlink", async (c) => {
		const auth = requireScope(c, "write");
		const ref = validate(projectGithubItemQuerySchema, {
			repo: `${c.req.param("owner")}/${c.req.param("name")}`,
			number: c.req.param("number"),
		});
		const { workspace } = await requireWorkspaceAccess(
			c,
			c.req.param("id"),
			"member",
			{ write: true },
		);
		const result = await unlinkOwnGithubItem(c.var.db, {
			userId: auth.user.id,
			workspaceId: workspace.id,
			repo: ref.repo,
			number: ref.number,
			selection: credentialSelectionRef(auth),
		});
		return c.json(result satisfies UnlinkGithubItemResult);
	});

/**
 * A project's GitHub issues and pull requests: the period and the filter
 * pick which are listed, while each one's totals are its whole total in the
 * project — any date and any member — over what the caller may read.
 */
export const projectGithubRoutes = new Hono<AppEnv>()
	.get("/:id/github-items", async (c) => {
		const query = validate(projectGithubQuerySchema, c.req.query());
		const { project, access, timezone } = await resolveProject(c);
		const [work, sessions] = await Promise.all([
			listGithubWork(c.var.db, {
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
		return c.json(
			await githubItemList(c, {
				workspaceId: project.workspaceId,
				work,
				sessions,
				timezone,
				query,
			}),
		);
	})
	// One issue or pull request: the project's readable work entries and
	// sessions on it, any date and member — what its panel shows.
	.get("/:id/github-items/:owner/:name/:number", async (c) => {
		const query = validate(projectGithubItemQuerySchema, {
			repo: `${c.req.param("owner")}/${c.req.param("name")}`,
			number: c.req.param("number"),
		});
		const { project, access, timezone } = await resolveProject(c);
		return c.json(
			await githubItemDetail(c, {
				workspaceId: project.workspaceId,
				projectId: project.id,
				access,
				timezone,
				repo: query.repo,
				number: query.number,
			}),
		);
	});
