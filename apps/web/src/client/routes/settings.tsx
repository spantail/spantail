import {
	createFileRoute,
	Navigate,
	Outlet,
	redirect,
	useRouterState,
} from "@tanstack/react-router";
import {
	ArchiveIcon,
	EyeIcon,
	LockIcon,
	ShieldIcon,
	UsersIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { AuthedRoot } from "@/components/authed-root";
import {
	canOpenSettingsPage,
	type SettingsPage,
	SettingsSidebar,
	settingsPageFor,
} from "@/components/settings-sidebar";
import {
	SettingsWorkspacePane,
	SettingsWorkspacePicker,
} from "@/components/settings-workspace-pane";
import {
	SidebarInset,
	SidebarProvider,
	SidebarTrigger,
} from "@/components/ui/sidebar";
import { WorkspaceAvatar } from "@/components/workspace-avatar";
import { authClient } from "@/lib/auth-client";
import { docsUrl } from "@/lib/docs";
import { useDocumentTitle } from "@/lib/document-title";
import {
	SettingsWorkspaceProvider,
	useSettingsWorkspace,
} from "@/lib/settings-workspace";
import { cn } from "@/lib/utils";

// Settings is a full-screen takeover, a sibling shell to /reports and
// /messages: the rail replaces the workspace navigation, grouped into Account,
// Workspace and Instance, with About at its foot. The Workspace pages carry a
// workspaces column that picks the workspace they edit. Every page shares one header — where it
// is, its name, one sentence with a docs link, and who can change it — so a
// page never explains its own access. Its own auth guard mirrors `_authed`.
export const Route = createFileRoute("/settings")({
	beforeLoad: async () => {
		const { data } = await authClient.getSession();
		if (!data) {
			throw redirect({ to: "/login" });
		}
		return { session: data };
	},
	component: SettingsLayout,
});

function SettingsLayout() {
	const { t } = useTranslation();
	const pathname = useRouterState({ select: (s) => s.location.pathname });
	const page = settingsPageFor(pathname);
	useDocumentTitle(
		page
			? `${t(`settings.pages.${page.key}.title`)} | ${t("settings.title")}`
			: t("settings.title"),
	);

	return (
		<AuthedRoot>
			{(me) => (
				<SettingsWorkspaceProvider isAdmin={me.user.isAdmin}>
					<SidebarProvider>
						<SettingsSidebar
							isAdmin={me.user.isAdmin}
							canManageTemplates={me.user.canManageTemplates}
						/>
						<SidebarInset className="h-svh overflow-hidden">
							{/* On mobile the sidebar is a closed Sheet; this bar opens it. */}
							<header className="flex h-12 shrink-0 items-center gap-2 border-b px-2 md:hidden">
								<SidebarTrigger />
								<span className="font-heading text-sm font-semibold tracking-tight">
									{t("settings.title")}
								</span>
							</header>
							<div className="flex min-h-0 flex-1">
								{page?.group === "workspace" && <SettingsWorkspacePane />}
								{/* A container, so pages lay out by the width the workspaces
							    column leaves them, not by the window's. */}
								<main className="@container min-w-0 flex-1 overflow-y-auto">
									{page && !canOpenSettingsPage(page, me.user) ? (
										// Instance pages are not offered to others; a stale link
										// lands on the first page instead.
										<Navigate to="/settings/profile" replace />
									) : (
										<>
											{page && (
												<PageHeader page={page} isAdmin={me.user.isAdmin} />
											)}
											<div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 pt-6 pb-16 md:px-6">
												{page?.group === "workspace" && <WorkspaceNotices />}
												<Outlet />
											</div>
										</>
									)}
								</main>
							</div>
						</SidebarInset>
					</SidebarProvider>
				</SettingsWorkspaceProvider>
			)}
		</AuthedRoot>
	);
}

/**
 * The page's header: where it is (its group, or the workspace being edited),
 * its name, one sentence with "Learn more", and a chip saying who can change
 * it — the same on every page.
 */
function PageHeader({
	page,
	isAdmin,
}: {
	page: SettingsPage;
	isAdmin: boolean;
}) {
	const { t, i18n } = useTranslation();
	const { selected, canManage } = useSettingsWorkspace();
	const access =
		page.group === "account"
			? { icon: <LockIcon />, text: t("settings.access.onlyYou") }
			: page.group === "workspace"
				? {
						icon: <UsersIcon />,
						text: canManage
							? t("settings.access.workspaceAdmins")
							: t("settings.access.viewOnly"),
					}
				: page.group === "instance"
					? {
							icon: <ShieldIcon />,
							text:
								page.access === "templates" && !isAdmin
									? t("settings.access.templateAuthors")
									: t("settings.access.instanceAdmins"),
						}
					: null;

	return (
		<div className="bg-background/90 sticky top-0 z-20 border-b backdrop-blur">
			<div className="mx-auto flex w-full max-w-3xl flex-col items-start gap-3 px-4 pt-6 pb-4 @lg:flex-row @lg:items-end @lg:justify-between @lg:gap-4 md:px-6">
				<div className="min-w-0">
					<div className="text-muted-foreground mb-1 flex min-h-4 items-center gap-1.5 text-xs">
						{page.group === "workspace" && selected ? (
							<>
								<span className="shrink-0">
									{t("settings.groups.workspace")}
								</span>
								<span aria-hidden="true">·</span>
								<WorkspaceAvatar
									name={selected.name}
									logoUrl={selected.logoUrl}
									className="size-3.5 rounded-[4px] text-[7px]"
								/>
								<span className="text-foreground truncate font-medium">
									{selected.name}
								</span>
							</>
						) : (
							page.group && <span>{t(`settings.groups.${page.group}`)}</span>
						)}
					</div>
					<h1 className="font-heading text-xl font-semibold tracking-tight">
						{t(`settings.pages.${page.key}.title`)}
					</h1>
					{page.docs && (
						<p className="text-muted-foreground mt-1 max-w-xl text-sm">
							{t(`settings.pages.${page.key}.description`)}{" "}
							<a
								href={docsUrl(i18n.language, page.docs.path, page.docs.anchor)}
								target="_blank"
								rel="noopener noreferrer"
								className="text-foreground decoration-foreground/20 hover:decoration-foreground font-medium whitespace-nowrap underline underline-offset-4"
							>
								{t("settings.learnMore")}
							</a>
						</p>
					)}
				</div>
				{page.group === "workspace" && <SettingsWorkspacePicker />}
				{access && (
					<span className="border-border text-muted-foreground mb-0.5 inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs [&_svg]:size-3">
						{access.icon}
						{access.text}
					</span>
				)}
			</div>
		</div>
	);
}

/**
 * The one bar for "you can only read this" and for an instance admin changing
 * a workspace they do not run — the same on every Workspace page.
 */
function WorkspaceNotices() {
	const { t } = useTranslation();
	const { selected, canManage, isAdmin } = useSettingsWorkspace();
	if (!selected) {
		return (
			<p className="text-muted-foreground text-sm">{t("workspace.none")}</p>
		);
	}
	const bars: {
		tone: "muted" | "warn";
		icon: React.ReactNode;
		text: string;
	}[] = [];
	if (selected.archivedAt) {
		bars.push({
			tone: "muted",
			icon: <ArchiveIcon />,
			text: t("settings.notice.archived"),
		});
	}
	if (!canManage) {
		bars.push({
			tone: "muted",
			icon: <EyeIcon />,
			text: t("settings.notice.viewOnly"),
		});
	} else if (
		isAdmin &&
		selected.role !== "owner" &&
		selected.role !== "admin"
	) {
		bars.push({
			tone: "warn",
			icon: <ShieldIcon />,
			text: selected.role
				? t("settings.notice.adminAsMember")
				: t("settings.notice.adminAsOutsider"),
		});
	}
	return bars.map((bar) => (
		<div
			key={bar.text}
			role="note"
			className={cn(
				"flex items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm [&_svg]:size-[15px] [&_svg]:shrink-0",
				bar.tone === "warn"
					? "border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200"
					: "border-border bg-muted/50 text-muted-foreground",
			)}
		>
			{bar.icon}
			{bar.text}
		</div>
	));
}
