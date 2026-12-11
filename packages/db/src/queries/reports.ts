import type { ReportFilters } from "@spantail/core";
import { and, count, desc, eq, type SQL, sql } from "drizzle-orm";
import type { Database } from "../index";
import { projects } from "../schema/domain";
import { reportContent, reports } from "../schema/reports";
import {
	type CredentialSelectionRef,
	reportCoveredCondition,
} from "./credential-access";

/** A report header: the mutable, queryable current state (no rendered body). */
export type ReportRow = typeof reports.$inferSelect;
/** The header is body-less, so list payloads use it as-is. */
export type ReportMetaRow = ReportRow;
export type ReportContentRow = typeof reportContent.$inferSelect;
/** Header fields supplied by the caller; id/version/timestamps are set here. */
export type ReportInsert = Omit<
	typeof reports.$inferInsert,
	"id" | "version" | "createdAt" | "updatedAt"
>;
export type ReportHeaderPatch = Pick<
	typeof reports.$inferInsert,
	| "name"
	| "templateId"
	| "filters"
	| "note"
	| "totalMinutes"
	| "snapshotProjectIds"
	| "snapshotWorkspaceIds"
>;

/**
 * Creates a report header (version 1) and its first immutable content version
 * atomically. D1 has no interactive transactions; batch keeps both writes in one
 * round trip. Returns the header plus the version-1 content row.
 */
export async function createReport(
	db: Database,
	values: ReportInsert & { content: string },
): Promise<{ report: ReportRow; content: ReportContentRow }> {
	const reportId = crypto.randomUUID();
	const { content, ...header } = values;
	const [reportRows, contentRows] = await db.batch([
		db
			.insert(reports)
			.values({ id: reportId, version: 1, ...header })
			.returning(),
		db
			.insert(reportContent)
			.values({
				id: crypto.randomUUID(),
				reportId,
				version: 1,
				content,
				note: header.note ?? null,
				filters: header.filters,
			})
			.returning(),
	]);
	const report = reportRows[0];
	const contentRow = contentRows[0];
	if (!report || !contentRow) throw new Error("report insert returned no row");
	return { report, content: contentRow };
}

export async function getReportById(
	db: Database,
	id: string,
): Promise<ReportRow | undefined> {
	return db.select().from(reports).where(eq(reports.id, id)).get();
}

/** The current (latest) content version of a report. */
export async function getCurrentReportContent(
	db: Database,
	reportId: string,
): Promise<ReportContentRow | undefined> {
	return db
		.select()
		.from(reportContent)
		.where(eq(reportContent.reportId, reportId))
		.orderBy(desc(reportContent.version))
		.limit(1)
		.get();
}

/**
 * The owning report id of a content version. Backs the admin read fallback on
 * content-scoped resources (discussion): the report id feeds the report-level
 * access check.
 */
export async function getReportIdForContent(
	db: Database,
	reportContentId: string,
): Promise<string | undefined> {
	const row = await db
		.select({ reportId: reportContent.reportId })
		.from(reportContent)
		.where(eq(reportContent.id, reportContentId))
		.get();
	return row?.reportId;
}

/**
 * The filters a content version was rendered with: null for a version
 * rendered before they were recorded, undefined for an unknown version.
 */
export async function getReportContentFilters(
	db: Database,
	reportContentId: string,
): Promise<ReportFilters | null | undefined> {
	const row = await db
		.select({ filters: reportContent.filters })
		.from(reportContent)
		.where(eq(reportContent.id, reportContentId))
		.get();
	return row?.filters;
}

export interface ListReportsFilter {
	templateId?: string;
	projectId?: string;
	from?: string;
	to?: string;
	/** A credential's selection: only the reports it covers. */
	selection?: CredentialSelectionRef;
}

export interface ListReportsPage extends ListReportsFilter {
	limit: number;
	offset: number;
}

/**
 * The optional report filters (template tab, period overlap, project) applied in
 * SQL, shared by every listing. `projectIds`/`workspaceIds` live in the `filters`
 * JSON, matched via json_extract / json_each (mirroring the work-entries tag
 * filter). Date strings (YYYY-MM-DD) compare chronologically. The scope
 * condition (owner or workspace) is prepended by the caller.
 */
function reportFilterConditions(filter: ListReportsFilter): SQL[] {
	const conditions: SQL[] = [];
	if (filter.selection)
		conditions.push(reportCoveredCondition(reports.filters, filter.selection));
	if (filter.templateId)
		conditions.push(eq(reports.templateId, filter.templateId));
	// Period overlap with the report's stored absolute range.
	if (filter.from)
		conditions.push(
			sql`json_extract(${reports.filters}, '$.dateRange.to') >= ${filter.from}`,
		);
	if (filter.to)
		conditions.push(
			sql`json_extract(${reports.filters}, '$.dateRange.from') <= ${filter.to}`,
		);
	// Project filter: a report listing explicit projectIds matches when it
	// includes the project; an all-projects report (no projectIds) matches when it
	// spans the project's workspace. The workspace match reads the frozen render
	// scope (`snapshot_workspace_ids`), since instance-scope reports store an empty
	// `filters.workspaceIds`; it falls back to the filter for legacy rows (which
	// hold the resolved set).
	if (filter.projectId)
		conditions.push(
			sql`(
				(json_array_length(coalesce(json_extract(${reports.filters}, '$.projectIds'), '[]')) > 0
					and exists (select 1 from json_each(json_extract(${reports.filters}, '$.projectIds')) where value = ${filter.projectId}))
				or
				(json_array_length(coalesce(json_extract(${reports.filters}, '$.projectIds'), '[]')) = 0
					and exists (select 1 from json_each(coalesce(${reports.snapshotWorkspaceIds}, json_extract(${reports.filters}, '$.workspaceIds')))
						where value = (select ${projects.workspaceId} from ${projects} where ${projects.id} = ${filter.projectId})))
			)`,
		);
	return conditions;
}

/** A single owner's reports. */
const ownerScope = (ownerUserId: string) =>
	eq(reports.ownerUserId, ownerUserId);

/**
 * Reports scoped to a single workspace (a workspace admin's `R*`): only reports
 * whose scope resolves to exactly this one workspace
 * (`filters.workspaceIds === [workspaceId]`). Multi-workspace reports are not a
 * per-workspace partial view — they stay visible to instance admins only.
 */
const workspaceScope = (workspaceId: string) => sql`(
	json_array_length(json_extract(${reports.filters}, '$.workspaceIds')) = 1
	and exists (select 1 from json_each(json_extract(${reports.filters}, '$.workspaceIds')) where value = ${workspaceId})
)`;

/** Runs a report listing for the given scope condition + optional filters. */
function listReportMeta(
	db: Database,
	scope: SQL,
	page: ListReportsPage,
): Promise<ReportMetaRow[]> {
	return (
		db
			.select()
			.from(reports)
			.where(and(scope, ...reportFilterConditions(page)))
			// id breaks createdAt ties so offset paging is stable.
			.orderBy(desc(reports.createdAt), desc(reports.id))
			.limit(page.limit)
			.offset(page.offset)
	);
}

/** Counts the reports a listing with the same scope and filters would page through. */
async function countReports(
	db: Database,
	scope: SQL,
	filter: ListReportsFilter,
): Promise<number> {
	const row = await db
		.select({ count: count() })
		.from(reports)
		.where(and(scope, ...reportFilterConditions(filter)))
		.get();
	return row?.count ?? 0;
}

/** List a single owner's report headers (no content), newest first. */
export function listReportMetaByOwner(
	db: Database,
	ownerUserId: string,
	page: ListReportsPage,
): Promise<ReportMetaRow[]> {
	return listReportMeta(db, ownerScope(ownerUserId), page);
}

export function countReportsByOwner(
	db: Database,
	ownerUserId: string,
	filter: ListReportsFilter,
): Promise<number> {
	return countReports(db, ownerScope(ownerUserId), filter);
}

/** List report headers scoped to a single workspace (see workspaceScope). */
export function listReportMetaByWorkspace(
	db: Database,
	workspaceId: string,
	page: ListReportsPage,
): Promise<ReportMetaRow[]> {
	return listReportMeta(db, workspaceScope(workspaceId), page);
}

export function countReportsByWorkspace(
	db: Database,
	workspaceId: string,
	filter: ListReportsFilter,
): Promise<number> {
	return countReports(db, workspaceScope(workspaceId), filter);
}

/** Distinct template ids that own at least one of the caller's reports. */
export async function listReportTemplateIdsByOwner(
	db: Database,
	ownerUserId: string,
): Promise<string[]> {
	const rows = await db
		.selectDistinct({ templateId: reports.templateId })
		.from(reports)
		.where(eq(reports.ownerUserId, ownerUserId));
	return rows.map((r) => r.templateId);
}

/**
 * Records an edit: bumps the header to `version` and appends a new immutable
 * content version, atomically. The caller computes `version` as the current
 * version + 1. Returns the updated header and the new content row.
 */
export async function updateReportWithNewVersion(
	db: Database,
	id: string,
	values: ReportHeaderPatch & {
		version: number;
		content: string;
		filters: ReportFilters;
	},
): Promise<{ report: ReportRow; content: ReportContentRow } | undefined> {
	const { version, content, ...header } = values;
	const [reportRows, contentRows] = await db.batch([
		db
			.update(reports)
			.set({ ...header, version })
			.where(eq(reports.id, id))
			.returning(),
		db
			.insert(reportContent)
			.values({
				id: crypto.randomUUID(),
				reportId: id,
				version,
				content,
				note: header.note ?? null,
				filters: values.filters,
			})
			.returning(),
	]);
	const report = reportRows[0];
	const contentRow = contentRows[0];
	if (!report || !contentRow) return undefined;
	return { report, content: contentRow };
}

export async function deleteReport(db: Database, id: string): Promise<void> {
	await db.delete(reports).where(eq(reports.id, id));
}

export async function countReportsByTemplateId(
	db: Database,
	templateId: string,
): Promise<number> {
	const rows = await db
		.select({ value: count() })
		.from(reports)
		.where(eq(reports.templateId, templateId));
	return rows[0]?.value ?? 0;
}
