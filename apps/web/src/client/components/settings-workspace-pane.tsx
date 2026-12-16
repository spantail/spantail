import { ShieldIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { WorkspaceAvatar } from "@/components/workspace-avatar";
import {
	useSettingsWorkspace,
	workspaceRoleKey,
} from "@/lib/settings-workspace";
import { cn } from "@/lib/utils";

/**
 * The column beside the Workspace pages: every workspace the user can see,
 * with the one the page edits highlighted. One click shows the same page for
 * another workspace; the app's open workspace stays as it is. An instance
 * admin also sees the workspaces they are not a member of, marked as such.
 * Hidden on mobile, where the page header offers a picker instead.
 */
export function SettingsWorkspacePane() {
	const { t } = useTranslation();
	const { workspaces, selected, selectId } = useSettingsWorkspace();

	return (
		<nav
			aria-label={t("settings.workspacePane.title")}
			className="border-border hidden w-56 shrink-0 flex-col border-r md:flex"
		>
			<div className="border-border flex h-[72px] shrink-0 items-center gap-2 border-b px-4">
				<span className="text-sm font-semibold">
					{t("settings.workspacePane.title")}
				</span>
				<span className="text-muted-foreground text-xs tabular-nums">
					{workspaces.length}
				</span>
			</div>
			<ul className="min-h-0 flex-1 overflow-y-auto">
				{workspaces.map((workspace) => {
					const active = workspace.id === selected?.id;
					return (
						<li key={workspace.id}>
							<button
								type="button"
								aria-current={active ? "true" : undefined}
								onClick={() => selectId(workspace.id)}
								className={cn(
									"border-border relative flex w-full items-center gap-3 border-b px-4 py-3 text-left transition-colors",
									active ? "bg-secondary" : "hover:bg-accent",
								)}
							>
								{active && (
									<span
										aria-hidden="true"
										className="bg-foreground absolute inset-y-0 left-0 w-[3px]"
									/>
								)}
								<WorkspaceAvatar
									name={workspace.name}
									logoUrl={workspace.logoUrl}
									className="size-8 text-[11px]"
								/>
								<span className="min-w-0 flex-1">
									<span
										className={cn(
											"block truncate text-sm",
											active ? "font-semibold" : "font-medium",
										)}
									>
										{workspace.name}
									</span>
									<span className="text-muted-foreground flex flex-wrap items-center gap-x-1 text-xs">
										<span
											className={cn(
												"inline-flex items-center gap-1",
												!workspace.role && "text-amber-700 dark:text-amber-300",
											)}
										>
											{!workspace.role && <ShieldIcon className="size-3" />}
											{t(workspaceRoleKey(workspace.role))}
										</span>
										{workspace.archivedAt && (
											<span>· {t("workspace.archivedBadge")}</span>
										)}
									</span>
								</span>
							</button>
						</li>
					);
				})}
			</ul>
		</nav>
	);
}

/** Replaces the column on mobile, where it is hidden. */
export function SettingsWorkspacePicker() {
	const { t } = useTranslation();
	const { workspaces, selected, selectId } = useSettingsWorkspace();
	if (workspaces.length < 2) return null;

	return (
		<div className="md:hidden">
			<Select value={selected?.id ?? ""} onValueChange={selectId}>
				<SelectTrigger size="sm" aria-label={t("settings.workspacePane.title")}>
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{workspaces.map((workspace) => (
						<SelectItem key={workspace.id} value={workspace.id}>
							{workspace.archivedAt
								? t("workspace.archivedOption", { name: workspace.name })
								: workspace.name}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</div>
	);
}
