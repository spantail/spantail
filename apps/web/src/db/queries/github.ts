import { and, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import { githubItemKey, parseGithubRef } from "#core";

import type { Database } from "../index";
import { agentSessions } from "../schema/agent-sessions";
import { workEntries } from "../schema/domain";
import {
	githubAppConfig,
	githubIdentities,
	githubInstallations,
	githubItems,
	githubRepoMappings,
	workEntryGithubLinks,
	workEntryGithubRefs,
} from "../schema/github";
import {
	type CredentialSelectionRef,
	selectionCondition,
} from "./credential-access";
import {
	type WorkEntryInsert,
	type WorkEntryRow,
	workEntryLinkInserts,
} from "./work-entries";

export type GithubAppConfigRow = typeof githubAppConfig.$inferSelect;
export type GithubInstallationRow = typeof githubInstallations.$inferSelect;
export type GithubRepoMappingRow = typeof githubRepoMappings.$inferSelect;
export type GithubIdentityRow = typeof githubIdentities.$inferSelect;
export type WorkEntryGithubRefRow = typeof workEntryGithubRefs.$inferSelect;
export type GithubItemRow = typeof githubItems.$inferSelect;

// One Spantail deployment owns exactly one BYO App.
const SINGLETON_ID = "singleton";

export async function getGithubAppConfig(
	db: Database,
): Promise<GithubAppConfigRow | undefined> {
	return db
		.select()
		.from(githubAppConfig)
		.where(eq(githubAppConfig.id, SINGLETON_ID))
		.get();
}

export async function upsertGithubAppConfig(
	db: Database,
	values: Omit<
		typeof githubAppConfig.$inferInsert,
		"id" | "createdAt" | "updatedAt"
	>,
): Promise<GithubAppConfigRow> {
	const rows = await db
		.insert(githubAppConfig)
		.values({ id: SINGLETON_ID, ...values })
		.onConflictDoUpdate({
			target: githubAppConfig.id,
			set: { ...values, updatedAt: new Date() },
		})
		.returning();
	const row = rows[0];
	if (!row) throw new Error("github app config upsert returned no row");
	return row;
}

export async function setGithubAppName(
	db: Database,
	name: string,
): Promise<void> {
	await db
		.update(githubAppConfig)
		.set({ name })
		.where(eq(githubAppConfig.id, SINGLETON_ID));
}

/**
 * Removes the App registration and its installations. Mappings survive on
 * purpose: without the App they keep UC2 working in degraded mode.
 */
export async function deleteGithubAppConfig(db: Database): Promise<void> {
	await db.batch([
		db.delete(githubAppConfig).where(eq(githubAppConfig.id, SINGLETON_ID)),
		db.delete(githubInstallations),
	]);
}

export async function upsertGithubInstallation(
	db: Database,
	values: {
		installationId: number;
		accountLogin: string;
		accountType: "User" | "Organization";
	},
): Promise<GithubInstallationRow> {
	const rows = await db
		.insert(githubInstallations)
		.values({ id: crypto.randomUUID(), ...values, suspendedAt: null })
		.onConflictDoUpdate({
			target: githubInstallations.installationId,
			set: {
				accountLogin: values.accountLogin,
				accountType: values.accountType,
				suspendedAt: null,
			},
		})
		.returning();
	const row = rows[0];
	if (!row) throw new Error("github installation upsert returned no row");
	return row;
}

export async function setGithubInstallationSuspended(
	db: Database,
	installationId: number,
	suspendedAt: Date | null,
): Promise<void> {
	await db
		.update(githubInstallations)
		.set({ suspendedAt })
		.where(eq(githubInstallations.installationId, installationId));
}

export async function deleteGithubInstallation(
	db: Database,
	installationId: number,
): Promise<void> {
	await db
		.delete(githubInstallations)
		.where(eq(githubInstallations.installationId, installationId));
}

export async function listGithubInstallations(
	db: Database,
): Promise<GithubInstallationRow[]> {
	return db
		.select()
		.from(githubInstallations)
		.orderBy(githubInstallations.accountLogin)
		.all();
}

export async function getGithubInstallation(
	db: Database,
	installationId: number,
): Promise<GithubInstallationRow | undefined> {
	return db
		.select()
		.from(githubInstallations)
		.where(eq(githubInstallations.installationId, installationId))
		.get();
}

export async function createGithubRepoMapping(
	db: Database,
	values: Omit<typeof githubRepoMappings.$inferInsert, "id" | "createdAt">,
): Promise<GithubRepoMappingRow> {
	const rows = await db
		.insert(githubRepoMappings)
		.values({ id: crypto.randomUUID(), ...values })
		.returning();
	const row = rows[0];
	if (!row) throw new Error("github repo mapping insert returned no row");
	return row;
}

export async function listGithubRepoMappingsByWorkspace(
	db: Database,
	workspaceId: string,
): Promise<GithubRepoMappingRow[]> {
	return db
		.select()
		.from(githubRepoMappings)
		.where(eq(githubRepoMappings.workspaceId, workspaceId))
		.orderBy(githubRepoMappings.repoFullName)
		.all();
}

export async function listAllGithubRepoMappings(
	db: Database,
): Promise<GithubRepoMappingRow[]> {
	return db
		.select()
		.from(githubRepoMappings)
		.orderBy(githubRepoMappings.repoFullName)
		.all();
}

export async function getGithubRepoMapping(
	db: Database,
	id: string,
): Promise<GithubRepoMappingRow | undefined> {
	return db
		.select()
		.from(githubRepoMappings)
		.where(eq(githubRepoMappings.id, id))
		.get();
}

export async function deleteGithubRepoMapping(
	db: Database,
	id: string,
): Promise<boolean> {
	const rows = await db
		.delete(githubRepoMappings)
		.where(eq(githubRepoMappings.id, id))
		.returning({ id: githubRepoMappings.id });
	return rows.length > 0;
}

export async function getGithubRepoMappingByFullName(
	db: Database,
	fullName: string,
): Promise<GithubRepoMappingRow | undefined> {
	return db
		.select()
		.from(githubRepoMappings)
		.where(eq(githubRepoMappings.repoFullName, fullName.toLowerCase()))
		.get();
}

export async function getGithubRepoMappingByRepoId(
	db: Database,
	repoId: number,
): Promise<GithubRepoMappingRow | undefined> {
	return db
		.select()
		.from(githubRepoMappings)
		.where(eq(githubRepoMappings.repoId, repoId))
		.get();
}

/**
 * Resolves a webhook repository to its mapping: numeric repo id first (it
 * survives renames), then the full name. When the id matched but the cached
 * full name drifted (rename/transfer), the row self-heals so full-name
 * lookups (UC2, totals) keep working.
 */
export async function getGithubRepoMappingForRepo(
	db: Database,
	repo: { repoId: number; fullName: string },
): Promise<GithubRepoMappingRow | undefined> {
	const fullName = repo.fullName.toLowerCase();
	const byId = await getGithubRepoMappingByRepoId(db, repo.repoId);
	if (byId) {
		if (byId.repoFullName !== fullName) {
			// Heal the mapping AND the entries' (repo, issue#) refs together —
			// the refs back the per-issue totals, which would otherwise reset
			// to zero under the new name.
			const [healed] = await db.batch([
				db
					.update(githubRepoMappings)
					.set({ repoFullName: fullName })
					.where(eq(githubRepoMappings.id, byId.id))
					.returning(),
				db
					.update(workEntryGithubRefs)
					.set({ repoFullName: fullName })
					.where(eq(workEntryGithubRefs.repoFullName, byId.repoFullName)),
				// An entry may already carry the same number under the new name
				// (added by hand before this heal): drop the old-name duplicate
				// so the rename cannot collide on the primary key.
				db.delete(workEntryGithubLinks).where(
					and(
						eq(workEntryGithubLinks.repoFullName, byId.repoFullName),
						sql`exists (
							select 1 from ${workEntryGithubLinks} as renamed
							where renamed.work_entry_id = ${workEntryGithubLinks.workEntryId}
							and renamed.repo_full_name = ${fullName}
							and renamed.number = ${workEntryGithubLinks.number}
						)`,
					),
				),
				db
					.update(workEntryGithubLinks)
					.set({ repoFullName: fullName })
					.where(eq(workEntryGithubLinks.repoFullName, byId.repoFullName)),
			]);
			return healed[0] ?? byId;
		}
		return byId;
	}
	const byName = await getGithubRepoMappingByFullName(db, fullName);
	if (!byName) return undefined;
	// A name match carrying a DIFFERENT stored repo id means the old repo was
	// renamed/transferred and an unrelated repository took its name: never
	// resolve that impostor to the old repo's project.
	if (byName.repoId !== null) return undefined;
	// A name-matched row without a repo id was registered manually; adopt the
	// id so future renames resolve.
	const adopted = await db
		.update(githubRepoMappings)
		.set({ repoId: repo.repoId })
		.where(eq(githubRepoMappings.id, byName.id))
		.returning();
	return adopted[0] ?? byName;
}

export async function getGithubIdentityByGithubUserId(
	db: Database,
	githubUserId: number,
): Promise<GithubIdentityRow | undefined> {
	return db
		.select()
		.from(githubIdentities)
		.where(eq(githubIdentities.githubUserId, githubUserId))
		.get();
}

export async function getGithubIdentityByUserId(
	db: Database,
	userId: string,
): Promise<GithubIdentityRow | undefined> {
	return db
		.select()
		.from(githubIdentities)
		.where(eq(githubIdentities.userId, userId))
		.get();
}

/**
 * Links a GitHub account to a user, replacing the user's previous link (a
 * relink after a GitHub account change). Cross-user collisions are the
 * caller's pre-check; the unique index is the backstop.
 */
export async function upsertGithubIdentityForUser(
	db: Database,
	values: { githubUserId: number; userId: string; login: string },
): Promise<GithubIdentityRow> {
	const rows = await db.batch([
		db
			.delete(githubIdentities)
			.where(eq(githubIdentities.userId, values.userId)),
		db
			.insert(githubIdentities)
			.values({ id: crypto.randomUUID(), ...values })
			.returning(),
	]);
	const row = rows[1][0];
	if (!row) throw new Error("github identity insert returned no row");
	return row;
}

export async function deleteGithubIdentityByUserId(
	db: Database,
	userId: string,
): Promise<boolean> {
	const rows = await db
		.delete(githubIdentities)
		.where(eq(githubIdentities.userId, userId))
		.returning({ id: githubIdentities.id });
	return rows.length > 0;
}

/**
 * Inserts a work entry together with its (repo, issue#) provenance and links
 * in one db.batch, so a duplicate comment id (webhook redelivery racing the
 * pre-check) rolls back the entry too — nothing half-written. The issue is
 * also one of the entry's GitHub refs.
 */
export async function createWorkEntryWithGithubRef(
	db: Database,
	values: WorkEntryInsert,
	ref: { repoFullName: string; issueNumber: number; commentId: number | null },
	agentSessionIds: string[] = [],
	// Further issues and pull requests the entry also carries.
	moreGithubRefs: { repo: string; number: number }[] = [],
): Promise<WorkEntryRow> {
	const id = crypto.randomUUID();
	const [rows] = await db.batch([
		db
			.insert(workEntries)
			.values({ id, ...values })
			.returning(),
		db.insert(workEntryGithubRefs).values({
			workEntryId: id,
			repoFullName: ref.repoFullName.toLowerCase(),
			issueNumber: ref.issueNumber,
			commentId: ref.commentId,
		}),
		...workEntryLinkInserts(db, id, {
			agentSessionIds,
			githubRefs: [
				{ repo: ref.repoFullName, number: ref.issueNumber },
				...moreGithubRefs,
			],
		}),
	]);
	const row = rows[0];
	if (!row) throw new Error("work entry insert returned no row");
	return row;
}

export async function getWorkEntryGithubRefByCommentId(
	db: Database,
	commentId: number,
): Promise<WorkEntryGithubRefRow | undefined> {
	return db
		.select()
		.from(workEntryGithubRefs)
		.where(eq(workEntryGithubRefs.commentId, commentId))
		.get();
}

/**
 * Total logged minutes across all work entries carrying (repo, issue#) —
 * logged from GitHub or linked by hand.
 */
export async function sumWorkEntryMinutesForGithubIssue(
	db: Database,
	workspaceId: string,
	repoFullName: string,
	issueNumber: number,
): Promise<number> {
	const row = await db
		.select({
			total: sql<number>`coalesce(sum(${workEntries.durationMinutes}), 0)`,
		})
		.from(workEntryGithubLinks)
		.innerJoin(
			workEntries,
			eq(workEntryGithubLinks.workEntryId, workEntries.id),
		)
		.where(
			and(
				eq(workEntries.workspaceId, workspaceId),
				eq(workEntryGithubLinks.repoFullName, repoFullName.toLowerCase()),
				eq(workEntryGithubLinks.number, issueNumber),
			),
		)
		.get();
	return row?.total ?? 0;
}

/** Records GitHub's current facts about an issue or pull request. */
export async function upsertGithubItem(
	db: Database,
	item: Omit<GithubItemRow, "updatedAt">,
): Promise<void> {
	const repoFullName = item.repoFullName.toLowerCase();
	await db
		.insert(githubItems)
		.values({ ...item, repoFullName })
		.onConflictDoUpdate({
			target: [githubItems.repoFullName, githubItems.number],
			set: {
				kind: item.kind,
				title: item.title,
				state: item.state,
				updatedAt: new Date(),
			},
		});
}

// Pairs bound per statement (two parameters each), under D1's 100 cap.
const ITEM_CHUNK = 45;

/** The cached facts of the given issues and pull requests that have any. */
export async function listGithubItems(
	db: Database,
	refs: { repo: string; number: number }[],
): Promise<GithubItemRow[]> {
	const rows: GithubItemRow[] = [];
	for (let i = 0; i < refs.length; i += ITEM_CHUNK) {
		const chunk = refs.slice(i, i + ITEM_CHUNK);
		rows.push(
			...(await db
				.select()
				.from(githubItems)
				.where(
					or(
						...chunk.map((ref) =>
							and(
								eq(githubItems.repoFullName, ref.repo.toLowerCase()),
								eq(githubItems.number, ref.number),
							),
						),
					),
				)),
		);
	}
	return rows;
}

/**
 * Removes one user's own links to an issue or pull request in a workspace:
 * the link rows on their work entries, and the reference on their agent
 * sessions (their bots' included; any spelling that names the item). Other
 * users' links, the entries and sessions themselves, an entry's GitHub
 * provenance, and the cached facts stay. A credential's selection narrows
 * which entries and sessions are reached. Returns how many entries and
 * sessions were unlinked.
 */
export async function unlinkOwnGithubItem(
	db: Database,
	query: {
		userId: string;
		workspaceId: string;
		repo: string;
		number: number;
		selection?: CredentialSelectionRef;
	},
): Promise<{ workEntries: number; agentSessions: number }> {
	const { userId, workspaceId, selection } = query;
	const key = githubItemKey(query.repo, query.number);
	const ownEntries = db
		.select({ id: workEntries.id })
		.from(workEntries)
		.where(
			and(
				eq(workEntries.userId, userId),
				eq(workEntries.workspaceId, workspaceId),
				selection ? selectionCondition(workEntries, selection) : undefined,
			),
		);
	const unlinkedEntries = await db
		.delete(workEntryGithubLinks)
		.where(
			and(
				eq(workEntryGithubLinks.repoFullName, query.repo.toLowerCase()),
				eq(workEntryGithubLinks.number, query.number),
				inArray(workEntryGithubLinks.workEntryId, ownEntries),
			),
		)
		.returning({ id: workEntryGithubLinks.workEntryId });

	// References are opaque strings, so which ones name the item is decided
	// by parsing; the update then drops exactly those, leaving any reference
	// ingest appends meanwhile.
	const sessions = await db
		.select({ id: agentSessions.id, refs: agentSessions.refs })
		.from(agentSessions)
		.where(
			and(
				eq(agentSessions.userId, userId),
				eq(agentSessions.workspaceId, workspaceId),
				isNotNull(agentSessions.refs),
				selection ? selectionCondition(agentSessions, selection) : undefined,
			),
		);
	const naming = new Set<string>();
	const ids: string[] = [];
	for (const session of sessions) {
		const matched = (session.refs ?? []).filter((ref) => {
			const parsed = parseGithubRef(ref);
			return (
				parsed !== null && githubItemKey(parsed.fullName, parsed.number) === key
			);
		});
		if (matched.length === 0) continue;
		ids.push(session.id);
		for (const ref of matched) naming.add(ref);
	}
	if (ids.length > 0) {
		const drop = JSON.stringify([...naming]);
		const remaining = sql`(select json_group_array(value) from (select value from json_each(${agentSessions.refs}) where value not in (select value from json_each(${drop})) order by key))`;
		await db
			.update(agentSessions)
			.set({
				refs: sql`case when json_array_length(${remaining}) = 0 then null else ${remaining} end`,
			})
			.where(
				and(
					eq(agentSessions.userId, userId),
					sql`${agentSessions.id} in (select value from json_each(${JSON.stringify(ids)}))`,
				),
			);
	}
	return {
		workEntries: unlinkedEntries.length,
		agentSessions: ids.length,
	};
}
