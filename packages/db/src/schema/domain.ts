import { PROJECT_SYMBOLS, workEntrySources } from "@spantail/core";
import { sql } from "drizzle-orm";
import {
	index,
	integer,
	primaryKey,
	sqliteTable,
	text,
	uniqueIndex,
} from "drizzle-orm/sqlite-core";

import { user } from "./auth";

export const createdAtMs = () =>
	integer("created_at", { mode: "timestamp_ms" })
		.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
		.notNull();

export const workspaces = sqliteTable("workspaces", {
	id: text("id").primaryKey(),
	slug: text("slug").notNull().unique(),
	name: text("name").notNull(),
	accentColor: text("accent_color").notNull().default("neutral"),
	// App-relative URL of the workspace logo served from R2, with a cache-busting
	// "?v=" version. Null when no logo is set.
	logoUrl: text("logo_url"),
	settings: text("settings", { mode: "json" })
		.$type<Record<string, unknown>>()
		.notNull()
		.default({}),
	createdAt: createdAtMs(),
	archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
});

export const workspaceMembers = sqliteTable(
	"workspace_members",
	{
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspaces.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		role: text("role", { enum: ["owner", "admin", "member"] }).notNull(),
		createdAt: createdAtMs(),
	},
	(table) => [
		primaryKey({ columns: [table.workspaceId, table.userId] }),
		index("workspace_members_user_idx").on(table.userId),
	],
);

export const projects = sqliteTable(
	"projects",
	{
		id: text("id").primaryKey(),
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspaces.id, { onDelete: "cascade" }),
		slug: text("slug").notNull(),
		name: text("name").notNull(),
		description: text("description"),
		// Color marker (OKLCH hue 0–359). Always set; the create form picks one
		// and this default covers rows created without an explicit color.
		hue: integer("hue").notNull().default(264),
		// Legacy shape marker, kept so the v1 API keeps the field. The app shows
		// the project icon (iconUrl, else the name's initial on the hue) instead.
		symbol: text("symbol", { enum: PROJECT_SYMBOLS })
			.notNull()
			.default("circle"),
		// App-relative URL of the project icon served from R2, with a
		// cache-busting "?v=" version. Null when no icon is uploaded.
		iconUrl: text("icon_url"),
		status: text("status", { enum: ["active", "archived"] })
			.notNull()
			.default("active"),
		createdAt: createdAtMs(),
		archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
	},
	(table) => [
		uniqueIndex("projects_workspace_slug_uq").on(table.workspaceId, table.slug),
	],
);

// Project-level access control. A project's entries are readable only by its
// members (plus workspace admins/owners and an entry's own author). Membership
// is binary — no per-project role — and is managed by workspace admins. A
// project member is always also a workspace member.
export const projectMembers = sqliteTable(
	"project_members",
	{
		projectId: text("project_id")
			.notNull()
			.references(() => projects.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		createdAt: createdAtMs(),
	},
	(table) => [
		primaryKey({ columns: [table.projectId, table.userId] }),
		index("project_members_user_idx").on(table.userId),
	],
);

export const workEntries = sqliteTable(
	"work_entries",
	{
		id: text("id").primaryKey(),
		// Denormalized workspace id keeps every query scoped by membership cheap.
		workspaceId: text("workspace_id")
			.notNull()
			.references(() => workspaces.id, { onDelete: "cascade" }),
		// Nullable: deleting a project sets this to null rather than cascading,
		// so the work history is preserved as un-assigned entries.
		projectId: text("project_id").references(() => projects.id, {
			onDelete: "set null",
		}),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		// Local date (YYYY-MM-DD) in the author's timezone, frozen at write time.
		entryDate: text("entry_date").notNull(),
		durationMinutes: integer("duration_minutes").notNull(),
		startedAt: integer("started_at", { mode: "timestamp_ms" }),
		endedAt: integer("ended_at", { mode: "timestamp_ms" }),
		description: text("description").notNull(),
		note: text("note"),
		tags: text("tags", { mode: "json" })
			.$type<string[]>()
			.notNull()
			.default([]),
		// Client channel the entry was created through (web/cli/mcp/api/github).
		source: text("source", { enum: workEntrySources }).notNull().default("web"),
		createdAt: createdAtMs(),
		updatedAt: integer("updated_at", { mode: "timestamp_ms" })
			.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
			.$onUpdate(() => new Date())
			.notNull(),
	},
	(table) => [
		index("work_entries_workspace_date_idx").on(
			table.workspaceId,
			table.entryDate,
		),
		index("work_entries_project_idx").on(table.projectId),
		index("work_entries_user_idx").on(table.userId),
	],
);
