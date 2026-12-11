import { index, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { projects, workspaces } from "./domain";
import { oauthConsent } from "./oauth";
import { userIngestTokens } from "./tokens";

/**
 * A credential's selection: what a signed-in device's API credential, or a
 * person's grant to an OAuth client, reaches when its access is `selected`
 * (docs/permissions.md, Credentials). Each row names a workspace and either no
 * project (the whole workspace: its projects, those created later included,
 * and its data without a project) or one of its projects. A workspace is
 * either whole or a set of projects, never both.
 *
 * One table per grant holder, so deleting the device, the grant, the
 * workspace, or the project removes its rows through real foreign keys.
 * Rows stay when the person loses access: what they can reach is checked on
 * every request, so regaining it restores the selection.
 */
const selectionColumns = () => ({
	id: text("id").primaryKey(),
	workspaceId: text("workspace_id")
		.notNull()
		.references(() => workspaces.id, { onDelete: "cascade" }),
	// Null: the whole workspace.
	projectId: text("project_id").references(() => projects.id, {
		onDelete: "cascade",
	}),
});

/** A signed-in device's selection (`user_ingest_tokens.access = selected`). */
export const deviceAccess = sqliteTable(
	"device_access",
	{
		deviceId: text("device_id")
			.notNull()
			.references(() => userIngestTokens.id, { onDelete: "cascade" }),
		...selectionColumns(),
	},
	(table) => [index("device_access_device_idx").on(table.deviceId)],
);

/** A grant's selection (`oauth_consent.access = selected`). */
export const oauthConsentAccess = sqliteTable(
	"oauth_consent_access",
	{
		consentId: text("consent_id")
			.notNull()
			.references(() => oauthConsent.id, { onDelete: "cascade" }),
		...selectionColumns(),
	},
	(table) => [index("oauth_consent_access_consent_idx").on(table.consentId)],
);
