import type { WorkspaceRole, WorkspaceWithRole } from "@spantail/core";
import { createContext, useContext, useState } from "react";

import { useWorkspace } from "@/lib/workspace";

interface SettingsWorkspaceValue {
	workspaces: WorkspaceWithRole[];
	selected: WorkspaceWithRole | null;
	selectId: (id: string) => void;
	/** Whether the signed-in user can manage the selected workspace. */
	canManage: boolean;
	/** Whether the signed-in user can delete the selected workspace (owner only). */
	canDelete: boolean;
	/**
	 * Whether the Workspace pages are read-only: the user cannot manage the
	 * workspace, or it is archived until someone restores it.
	 */
	readOnly: boolean;
	/** Whether the signed-in user is an instance admin. */
	isAdmin: boolean;
}

const SettingsWorkspaceContext = createContext<SettingsWorkspaceValue | null>(
	null,
);

/** The i18n key for the user's role in a workspace (null: not a member). */
export function workspaceRoleKey(role: WorkspaceRole | null): string {
	return role ? `roles.${role}` : "settings.workspacePane.notMember";
}

/**
 * Which workspace the Workspace pages of Settings operate on. The selection
 * is settings-local: it defaults to the app-wide active workspace and
 * survives switching between pages, but it never changes the active
 * workspace itself. Instance admins see every workspace on the instance (with
 * `role: null`), so they can administer workspaces they are not a member of.
 */
export function SettingsWorkspaceProvider({
	isAdmin,
	children,
}: {
	isAdmin: boolean;
	children: React.ReactNode;
}) {
	const { workspaces, current } = useWorkspace();
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const selected =
		workspaces.find((w) => w.id === selectedId) ??
		current ??
		workspaces[0] ??
		null;
	const canManage =
		selected != null &&
		(isAdmin || selected.role === "owner" || selected.role === "admin");
	// Deletion is stricter than management: workspace admins configure, only
	// the owner (or an instance admin) can destroy the container.
	const canDelete = selected != null && (isAdmin || selected.role === "owner");

	return (
		<SettingsWorkspaceContext.Provider
			value={{
				workspaces,
				selected,
				selectId: setSelectedId,
				canManage,
				canDelete,
				readOnly: !canManage || Boolean(selected?.archivedAt),
				isAdmin,
			}}
		>
			{children}
		</SettingsWorkspaceContext.Provider>
	);
}

export function useSettingsWorkspace(): SettingsWorkspaceValue {
	const value = useContext(SettingsWorkspaceContext);
	if (!value)
		throw new Error(
			"useSettingsWorkspace must be used inside SettingsWorkspaceProvider",
		);
	return value;
}
