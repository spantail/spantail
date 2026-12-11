import type {
	CredentialAccessInput,
	CredentialAccessMode,
} from "@spantail/core";
import { and, eq, inArray, type SQL, sql } from "drizzle-orm";
import type { AnySQLiteColumn } from "drizzle-orm/sqlite-core";

import type { Database } from "../index";
import { deviceAccess, oauthConsentAccess } from "../schema/credential-access";
import { projects, workspaces } from "../schema/domain";
import { oauthConsent } from "../schema/oauth";
import { userIngestTokens } from "../schema/tokens";

/**
 * Which credential's selection a query is narrowed by: a signed-in device's
 * (`device_access`) or a person's grant to an OAuth client
 * (`oauth_consent_access`). See docs/permissions.md (Credentials).
 */
export interface CredentialSelectionRef {
	holder: "device" | "consent";
	id: string;
}

/** One selection row: a whole workspace (`projectId: null`) or a project. */
export interface CredentialSelectionEntry {
	workspaceId: string;
	projectId: string | null;
}

const HOLDERS = {
	device: { table: "device_access", holder: "device_id" },
	consent: { table: "oauth_consent_access", holder: "consent_id" },
} as const;

/** The workspaces the credential selected whole, as a subquery. */
function wholeWorkspaces(ref: CredentialSelectionRef): SQL {
	const { table, holder } = HOLDERS[ref.holder];
	return sql`(select workspace_id from ${sql.raw(table)} where ${sql.raw(holder)} = ${ref.id} and project_id is null)`;
}

/** The projects the credential selected one by one, as a subquery. */
function selectedProjects(ref: CredentialSelectionRef): SQL {
	const { table, holder } = HOLDERS[ref.holder];
	return sql`(select project_id from ${sql.raw(table)} where ${sql.raw(holder)} = ${ref.id} and project_id is not null)`;
}

/**
 * The rows of project-owned data (work entries, agent sessions) a credential's
 * selection reaches: those in a workspace it selected whole, or in a project
 * it selected. Data without a project is reached only through a whole
 * workspace, and data without a workspace (Other) never. The selection is
 * read in SQL, so it adds two bound parameters however large it is.
 */
export function selectionCondition(
	columns: { workspaceId: AnySQLiteColumn; projectId: AnySQLiteColumn },
	ref: CredentialSelectionRef,
): SQL {
	return sql`(${columns.workspaceId} in ${wholeWorkspaces(ref)} or ${columns.projectId} in ${selectedProjects(ref)})`;
}

/**
 * Whether a credential's selection covers everything a report's filters
 * cover (`filters` is the JSON of ReportFilters): an instance-scope report
 * (no workspace) never; otherwise every workspace selected whole, or, for a
 * report narrowed to some projects of its workspace, each of those projects
 * selected. A report is reachable only when it is covered.
 */
export function reportCoveredCondition(
	filters: SQL | AnySQLiteColumn,
	ref: CredentialSelectionRef,
): SQL {
	return sql`(json_array_length(${filters}, '$.workspaceIds') > 0 and (
		not exists (select 1 from json_each(${filters}, '$.workspaceIds') w where w.value not in ${wholeWorkspaces(ref)})
		or (coalesce(json_array_length(${filters}, '$.projectIds'), 0) > 0
			and not exists (select 1 from json_each(${filters}, '$.projectIds') p where p.value not in ${selectedProjects(ref)}))
	))`;
}

/** Whether a credential's selection covers these report filters. */
export async function isReportFiltersCovered(
	db: Database,
	filters: { workspaceIds: string[]; projectIds?: string[] },
	ref: CredentialSelectionRef,
): Promise<boolean> {
	const row = await db.get<{ covered: number }>(
		sql`select ${reportCoveredCondition(sql`${JSON.stringify(filters)}`, ref)} as covered`,
	);
	return row?.covered === 1;
}

/** A credential's selection rows. */
export async function listCredentialSelection(
	db: Database,
	ref: CredentialSelectionRef,
): Promise<CredentialSelectionEntry[]> {
	if (ref.holder === "device") {
		return db
			.select({
				workspaceId: deviceAccess.workspaceId,
				projectId: deviceAccess.projectId,
			})
			.from(deviceAccess)
			.where(eq(deviceAccess.deviceId, ref.id));
	}
	return db
		.select({
			workspaceId: oauthConsentAccess.workspaceId,
			projectId: oauthConsentAccess.projectId,
		})
		.from(oauthConsentAccess)
		.where(eq(oauthConsentAccess.consentId, ref.id));
}

/** A selection row with the names Settings shows. */
export interface NamedSelectionEntry extends CredentialSelectionEntry {
	workspaceName: string;
	projectName: string | null;
}

const SELECTION_ID_CHUNK = 100;

/** The selection rows of several credentials of one holder kind, with names. */
export async function listNamedCredentialSelections(
	db: Database,
	holder: CredentialSelectionRef["holder"],
	ids: string[],
): Promise<Map<string, NamedSelectionEntry[]>> {
	const bySelection = new Map<string, NamedSelectionEntry[]>();
	if (ids.length === 0) return bySelection;
	const table = holder === "device" ? deviceAccess : oauthConsentAccess;
	const holderId =
		holder === "device" ? deviceAccess.deviceId : oauthConsentAccess.consentId;
	// D1 caps a query at 100 bound parameters, so read the ids in chunks. Each
	// credential's rows fall in one chunk, so its entries keep their order.
	for (let i = 0; i < ids.length; i += SELECTION_ID_CHUNK) {
		const rows = await db
			.select({
				holderId,
				workspaceId: table.workspaceId,
				projectId: table.projectId,
				workspaceName: workspaces.name,
				projectName: projects.name,
			})
			.from(table)
			.innerJoin(workspaces, eq(workspaces.id, table.workspaceId))
			.leftJoin(projects, eq(projects.id, table.projectId))
			.where(inArray(holderId, ids.slice(i, i + SELECTION_ID_CHUNK)))
			.orderBy(workspaces.name, projects.name);
		for (const { holderId: id, ...entry } of rows) {
			bySelection.set(id, [...(bySelection.get(id) ?? []), entry]);
		}
	}
	return bySelection;
}

function selectionRows(access: CredentialAccessInput) {
	if (access.mode === "all") return [];
	return access.workspaces.flatMap(({ workspaceId, projectIds }) =>
		(projectIds ?? [null]).map((projectId) => ({
			id: crypto.randomUUID(),
			workspaceId,
			projectId,
		})),
	);
}

/**
 * The statements that set a signed-in device's access: its mode and its
 * selection, replaced whole. Run them in one batch.
 */
export function deviceAccessWrites(
	db: Database,
	deviceId: string,
	access: CredentialAccessInput,
) {
	const rows = selectionRows(access).map((row) => ({ ...row, deviceId }));
	return [
		db
			.update(userIngestTokens)
			.set({ access: access.mode })
			.where(eq(userIngestTokens.id, deviceId)),
		db.delete(deviceAccess).where(eq(deviceAccess.deviceId, deviceId)),
		...rows.map((row) => db.insert(deviceAccess).values(row)),
	] as const;
}

/**
 * The statements that set a grant's access: its mode and its selection,
 * replaced whole. Run them in one batch.
 */
export function consentAccessWrites(
	db: Database,
	consentId: string,
	access: CredentialAccessInput,
) {
	const rows = selectionRows(access).map((row) => ({ ...row, consentId }));
	return [
		db
			.update(oauthConsent)
			.set({ access: access.mode })
			.where(eq(oauthConsent.id, consentId)),
		db
			.delete(oauthConsentAccess)
			.where(eq(oauthConsentAccess.consentId, consentId)),
		...rows.map((row) => db.insert(oauthConsentAccess).values(row)),
	] as const;
}

/** Sets a signed-in device's access, when the device is the user's live one. */
export async function setDeviceAccess(
	db: Database,
	userId: string,
	deviceId: string,
	access: CredentialAccessInput,
): Promise<boolean> {
	const device = await db
		.select({ id: userIngestTokens.id })
		.from(userIngestTokens)
		.where(
			and(
				eq(userIngestTokens.id, deviceId),
				eq(userIngestTokens.userId, userId),
				eq(userIngestTokens.kind, "machine"),
				sql`${userIngestTokens.revokedAt} is null`,
				sql`${userIngestTokens.apiTokenHash} is not null`,
			),
		)
		.get();
	if (!device) return false;
	const [first, ...rest] = deviceAccessWrites(db, deviceId, access);
	await db.batch([first, ...rest]);
	return true;
}

/** Sets a grant's access, when the grant is the user's. */
export async function setConsentAccess(
	db: Database,
	userId: string,
	consentId: string,
	access: CredentialAccessInput,
): Promise<boolean> {
	const grant = await db
		.select({ id: oauthConsent.id })
		.from(oauthConsent)
		.where(and(eq(oauthConsent.id, consentId), eq(oauthConsent.userId, userId)))
		.get();
	if (!grant) return false;
	const [first, ...rest] = consentAccessWrites(db, consentId, access);
	await db.batch([first, ...rest]);
	return true;
}

/** The access mode of a person's grant to a client, if they have one. */
export async function findConsentAccess(
	db: Database,
	clientId: string,
	userId: string,
): Promise<{ id: string; access: CredentialAccessMode } | undefined> {
	return db
		.select({ id: oauthConsent.id, access: oauthConsent.access })
		.from(oauthConsent)
		.where(
			and(eq(oauthConsent.clientId, clientId), eq(oauthConsent.userId, userId)),
		)
		.get();
}
