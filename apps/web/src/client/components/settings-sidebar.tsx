import { Link, useRouterState } from "@tanstack/react-router";
import {
	AppWindowIcon,
	BotIcon,
	ChevronsUpDownIcon,
	FileTextIcon,
	FolderIcon,
	InfoIcon,
	KeyRoundIcon,
	LaptopIcon,
	MailIcon,
	SettingsIcon,
	ShieldIcon,
	UserIcon,
	UsersIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { GitHubIcon } from "@/components/provider-icons";
import { RailHeader } from "@/components/rail-header";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarGroup,
	SidebarGroupLabel,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarRail,
	useSidebar,
} from "@/components/ui/sidebar";
import { WorkspaceAvatar } from "@/components/workspace-avatar";
import type { DocsAnchor } from "@/lib/docs";
import {
	useSettingsWorkspace,
	workspaceRoleKey,
} from "@/lib/settings-workspace";
import { cn } from "@/lib/utils";

export type SettingsGroup = "account" | "workspace" | "instance";

type SettingsPath =
	| "/settings/profile"
	| "/settings/sign-in"
	| "/settings/github-account"
	| "/settings/agents"
	| "/settings/devices"
	| "/settings/general"
	| "/settings/projects"
	| "/settings/members"
	| "/settings/repositories"
	| "/settings/users"
	| "/settings/email-sign-in"
	| "/settings/github-app"
	| "/settings/oauth-apps"
	| "/settings/templates"
	| "/settings/about";

export interface SettingsPage {
	to: SettingsPath;
	/** i18n key under `settings.pages`: its `title` and `description`. */
	key: string;
	icon: React.ComponentType<{ className?: string }>;
	/** The rail group; null for About, pinned at the rail's foot. */
	group: SettingsGroup | null;
	/**
	 * Who may open an Instance page: instance admins, or also template
	 * authors (report templates).
	 */
	access?: "admin" | "templates";
	/** The docs page the header's "Learn more" opens. */
	docs?: { path: string; anchor?: DocsAnchor };
}

// Every page of the Settings takeover, in rail order: Account (yours), the
// workspace picked in the rail's switcher, the Instance (admins), then About.
const SETTINGS_PAGES: SettingsPage[] = [
	{
		to: "/settings/profile",
		key: "profile",
		icon: UserIcon,
		group: "account",
		docs: {
			path: "guides/account-preferences/",
			anchor: { en: "profile", ja: "プロフィール" },
		},
	},
	{
		to: "/settings/sign-in",
		key: "signIn",
		icon: KeyRoundIcon,
		group: "account",
		docs: {
			path: "guides/account-preferences/",
			anchor: { en: "sign-in", ja: "サインイン" },
		},
	},
	{
		to: "/settings/github-account",
		key: "githubAccount",
		icon: GitHubIcon,
		group: "account",
		docs: { path: "getting-started/github/" },
	},
	{
		to: "/settings/agents",
		key: "agents",
		icon: BotIcon,
		group: "account",
		docs: {
			path: "guides/account-preferences/",
			anchor: { en: "agents", ja: "エージェント" },
		},
	},
	{
		to: "/settings/devices",
		key: "devices",
		icon: LaptopIcon,
		group: "account",
		docs: {
			path: "guides/account-preferences/",
			anchor: { en: "devices--apps", ja: "端末とアプリ" },
		},
	},
	{
		to: "/settings/general",
		key: "general",
		icon: SettingsIcon,
		group: "workspace",
		docs: { path: "admin/workspace-settings/" },
	},
	{
		to: "/settings/projects",
		key: "projects",
		icon: FolderIcon,
		group: "workspace",
		docs: { path: "admin/projects/" },
	},
	{
		to: "/settings/members",
		key: "members",
		icon: UsersIcon,
		group: "workspace",
		docs: { path: "admin/members/" },
	},
	{
		to: "/settings/repositories",
		key: "repositories",
		icon: GitHubIcon,
		group: "workspace",
		docs: { path: "admin/github-integration/" },
	},
	{
		to: "/settings/users",
		key: "users",
		icon: UsersIcon,
		group: "instance",
		access: "admin",
		docs: { path: "admin/users/" },
	},
	{
		to: "/settings/email-sign-in",
		key: "emailSignIn",
		icon: MailIcon,
		group: "instance",
		access: "admin",
		docs: { path: "admin/system-settings/" },
	},
	{
		to: "/settings/github-app",
		key: "githubApp",
		icon: GitHubIcon,
		group: "instance",
		access: "admin",
		docs: { path: "admin/github-integration/" },
	},
	{
		to: "/settings/oauth-apps",
		key: "oauthApps",
		icon: AppWindowIcon,
		group: "instance",
		access: "admin",
		docs: { path: "admin/oauth-apps/" },
	},
	{
		to: "/settings/templates",
		key: "templates",
		icon: FileTextIcon,
		group: "instance",
		access: "templates",
		docs: { path: "admin/report-templates/" },
	},
	{ to: "/settings/about", key: "about", icon: InfoIcon, group: null },
];

/** The settings page a pathname shows, if any. */
export function settingsPageFor(pathname: string): SettingsPage | undefined {
	return SETTINGS_PAGES.find((page) => page.to === pathname);
}

/** Whether the signed-in user may open a page (Instance pages are gated). */
export function canOpenSettingsPage(
	page: SettingsPage,
	user: { isAdmin: boolean; canManageTemplates: boolean },
): boolean {
	if (page.access === "admin") return user.isAdmin;
	if (page.access === "templates")
		return user.isAdmin || user.canManageTemplates;
	return true;
}

export function SettingsSidebar({
	isAdmin,
	canManageTemplates,
}: {
	isAdmin: boolean;
	canManageTemplates: boolean;
}) {
	const { t } = useTranslation();
	const { setOpenMobile } = useSidebar();
	const pathname = useRouterState({ select: (s) => s.location.pathname });
	const pages = (group: SettingsGroup | null) =>
		SETTINGS_PAGES.filter(
			(page) =>
				page.group === group &&
				canOpenSettingsPage(page, { isAdmin, canManageTemplates }),
		);
	const item = (page: SettingsPage) => (
		<SidebarMenuItem key={page.to}>
			<SidebarMenuButton
				asChild
				isActive={pathname === page.to}
				tooltip={t(`settings.pages.${page.key}.title`)}
				className="h-9"
				onClick={() => setOpenMobile(false)}
			>
				<Link to={page.to}>
					<page.icon />
					<span>{t(`settings.pages.${page.key}.title`)}</span>
				</Link>
			</SidebarMenuButton>
		</SidebarMenuItem>
	);
	const instancePages = pages("instance");

	return (
		<Sidebar collapsible="icon">
			<RailHeader
				title={t("settings.title")}
				closeLabel={t("settings.rail.close")}
			/>
			<SidebarContent>
				<SidebarGroup>
					<SidebarGroupLabel className="text-[11px] tracking-wider uppercase">
						{t("settings.groups.account")}
					</SidebarGroupLabel>
					<SidebarMenu>{pages("account").map(item)}</SidebarMenu>
				</SidebarGroup>
				<SidebarGroup>
					<SidebarGroupLabel className="text-[11px] tracking-wider uppercase">
						{t("settings.groups.workspace")}
					</SidebarGroupLabel>
					<SidebarMenu>
						<WorkspaceSwitcher />
						{pages("workspace").map(item)}
					</SidebarMenu>
				</SidebarGroup>
				{instancePages.length > 0 && (
					<SidebarGroup>
						<SidebarGroupLabel className="text-[11px] tracking-wider uppercase">
							{t("settings.groups.instance")}
							<span className="ml-auto inline-flex items-center gap-1 tracking-normal normal-case">
								<ShieldIcon className="size-3" />
								{isAdmin
									? t("settings.groups.instanceAdmins")
									: t("settings.groups.instanceTemplates")}
							</span>
						</SidebarGroupLabel>
						<SidebarMenu>{instancePages.map(item)}</SidebarMenu>
					</SidebarGroup>
				)}
			</SidebarContent>
			<SidebarFooter className="border-t">
				<SidebarMenu>{pages(null).map(item)}</SidebarMenu>
			</SidebarFooter>
			<SidebarRail />
		</Sidebar>
	);
}

/**
 * Picks the workspace the Workspace pages edit. Settings-local: the app's
 * open workspace stays as it is. An instance admin also sees the workspaces
 * they are not a member of, marked as such.
 */
function WorkspaceSwitcher() {
	const { t } = useTranslation();
	const { workspaces, selected, selectId } = useSettingsWorkspace();
	if (!selected) return null;
	const role = (workspace: (typeof workspaces)[number]) =>
		t(workspaceRoleKey(workspace.role));

	return (
		<SidebarMenuItem className="mb-1">
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<SidebarMenuButton
						size="lg"
						tooltip={selected.name}
						className="bg-background h-11 border shadow-xs"
					>
						<WorkspaceAvatar
							name={selected.name}
							logoUrl={selected.logoUrl}
							className="size-6 rounded-md text-[10px]"
						/>
						<span className="flex min-w-0 flex-1 flex-col leading-tight">
							<span className="truncate font-medium">{selected.name}</span>
							<span className="text-muted-foreground truncate text-[11px]">
								{role(selected)}
							</span>
						</span>
						<ChevronsUpDownIcon className="text-muted-foreground ml-auto size-3.5" />
					</SidebarMenuButton>
				</DropdownMenuTrigger>
				<DropdownMenuContent
					align="start"
					aria-label={t("settings.switcher.label")}
					className="w-(--radix-dropdown-menu-trigger-width) min-w-64"
				>
					{workspaces.map((workspace) => (
						<DropdownMenuItem
							key={workspace.id}
							onSelect={() => selectId(workspace.id)}
							className={cn(workspace.id === selected.id && "bg-secondary")}
						>
							<WorkspaceAvatar
								name={workspace.name}
								logoUrl={workspace.logoUrl}
								className="size-5 rounded-md text-[9px]"
							/>
							<span className="min-w-0 flex-1 truncate">
								{workspace.archivedAt
									? t("workspace.archivedOption", { name: workspace.name })
									: workspace.name}
							</span>
							<span
								className={cn(
									"inline-flex shrink-0 items-center gap-1 text-[11px]",
									workspace.role
										? "text-muted-foreground"
										: "text-amber-700 dark:text-amber-300",
								)}
							>
								{!workspace.role && <ShieldIcon className="size-3" />}
								{role(workspace)}
							</span>
						</DropdownMenuItem>
					))}
					<p className="text-muted-foreground px-2 pt-1.5 pb-1 text-[11px]">
						{t("settings.switcher.note")}
					</p>
				</DropdownMenuContent>
			</DropdownMenu>
		</SidebarMenuItem>
	);
}
