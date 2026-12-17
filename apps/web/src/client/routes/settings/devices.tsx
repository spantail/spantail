import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
	AppWindowIcon,
	BotIcon,
	LaptopIcon,
	PlusIcon,
	ServerIcon,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import type { ConnectedApp, CredentialAccess, UserIngestToken } from "#core";

import { CredentialAccessDialog } from "@/components/credential-access-dialog";
import { describeCredentialAccess } from "@/components/credential-access-picker";
import { EnvironmentTokenDialog } from "@/components/environment-token-dialog";
import {
	ConfirmDialog,
	EmptyRow,
	RowIcon,
	RowMenu,
	SeeAlso,
	SettingsCard,
	SettingsList,
	StatusPill,
	useSettingsDates,
} from "@/components/settings-kit";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { isArchivedWorkspaceRefusal } from "@/lib/archived-refusal";

export const Route = createFileRoute("/settings/devices")({
	component: DevicesPage,
});

/** Whether a token's expiry has passed; such a token is rejected like a revoked one. */
function isExpired(expiresAt: string | null, now = Date.now()): boolean {
	return expiresAt !== null && Date.parse(expiresAt) <= now;
}

/**
 * Everything that can act as the user: the devices they signed in on, the
 * environment tokens they placed where nobody signs in (CI), and the apps
 * they allowed (MCP clients). Each is revocable; a device's and an app's
 * access can be narrowed, and the sessions that began on a device or with a
 * token can be deleted. Revoked ones stay listed while they still carry
 * sessions, so a lost device's can be deleted after revoking it.
 */
function DevicesPage() {
	const { t } = useTranslation();
	const tokens = useQuery({
		queryKey: ["ingest-tokens"],
		queryFn: () => api.listIngestTokens({ includeRevoked: true }),
	});
	const apps = useQuery({
		queryKey: ["connected-apps"],
		queryFn: () => api.listConnectedApps(),
	});
	const [addingToken, setAddingToken] = useState(false);
	const devices = (tokens.data ?? []).filter((x) => x.kind === "machine");
	const environment = (tokens.data ?? []).filter(
		(x) => x.kind === "environment",
	);

	return (
		<>
			<SettingsCard
				title={t("settings.devices.signedIn")}
				description={t("settings.devices.signedInDescription")}
			>
				<SettingsList>
					{tokens.isSuccess && devices.length === 0 && (
						<EmptyRow>{t("settings.devices.signedInEmpty")}</EmptyRow>
					)}
					{devices.map((token) => (
						<TokenRow key={token.id} token={token} />
					))}
				</SettingsList>
			</SettingsCard>
			<SettingsCard
				title={t("settings.devices.environment")}
				description={t("settings.devices.environmentDescription")}
				action={
					<Button
						variant="outline"
						size="sm"
						onClick={() => setAddingToken(true)}
					>
						<PlusIcon />
						{t("settings.devices.addToken")}
					</Button>
				}
			>
				<SettingsList>
					{tokens.isSuccess && environment.length === 0 && (
						<EmptyRow>{t("settings.none")}</EmptyRow>
					)}
					{environment.map((token) => (
						<TokenRow key={token.id} token={token} />
					))}
				</SettingsList>
				<EnvironmentTokenDialog
					open={addingToken}
					onOpenChange={setAddingToken}
				/>
			</SettingsCard>
			<SettingsCard
				title={t("settings.devices.apps")}
				description={t("settings.devices.appsDescription")}
			>
				<SettingsList>
					{apps.isSuccess && apps.data.length === 0 && (
						<EmptyRow>{t("settings.none")}</EmptyRow>
					)}
					{(apps.data ?? []).map((app) => (
						<AppRow key={app.id} app={app} />
					))}
				</SettingsList>
			</SettingsCard>
			<SeeAlso to="/settings/agents" icon={<BotIcon />}>
				{t("settings.devices.seeAgentsBefore")}
				<span className="text-foreground font-medium">
					{t("settings.pages.agents.title")}
				</span>
				{t("settings.devices.seeAgentsAfter")}
			</SeeAlso>
		</>
	);
}

/** A credential row: its mark, name with pills, one line of facts, and its menu. */
function CredentialRow({
	icon,
	name,
	pills,
	meta,
	menu,
}: {
	icon: React.ReactNode;
	name: string;
	pills: React.ReactNode;
	meta: string;
	menu: React.ReactNode;
}) {
	return (
		<li className="flex items-center gap-3 py-3">
			<RowIcon>{icon}</RowIcon>
			<span className="min-w-0 flex-1">
				<span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
					<span className="truncate">{name}</span>
					{pills}
				</span>
				<span className="text-muted-foreground block truncate text-xs">
					{meta}
				</span>
			</span>
			{menu}
		</li>
	);
}

/**
 * What a credential can reach, as one pill: All, the number of workspaces and
 * projects chosen, or None once nothing chosen is reachable. The names show
 * on hover.
 */
function AccessPill({ access }: { access: CredentialAccess }) {
	const { t } = useTranslation();
	let reach: string;
	if (access.mode === "all") reach = t("settings.devices.accessAll");
	else if (access.reachesNothing) reach = t("settings.devices.accessNone");
	else {
		const workspaces = access.workspaces.filter((w) => w.projects === null);
		const projects = access.workspaces.flatMap((w) => w.projects ?? []);
		reach =
			[
				workspaces.length > 0 &&
					t("settings.devices.accessWorkspaces", { count: workspaces.length }),
				projects.length > 0 &&
					t("settings.devices.accessProjects", { count: projects.length }),
			]
				.filter(Boolean)
				.join(t("settings.devices.accessJoin")) ||
			t("settings.devices.accessNone");
	}
	return (
		<StatusPill title={describeCredentialAccess(access, t)}>
			{t("settings.devices.access", { reach })}
		</StatusPill>
	);
}

/** A signed-in device or an environment token. */
function TokenRow({ token }: { token: UserIngestToken }) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const dates = useSettingsDates();
	const [dialog, setDialog] = useState<"access" | "revoke" | "delete" | null>(
		null,
	);
	const close = () => setDialog(null);
	const revoke = useMutation({
		mutationFn: () => api.revokeIngestToken(token.id),
		onSuccess: async () => {
			close();
			toast.success(t("settings.devices.revoked"));
			await queryClient.invalidateQueries({ queryKey: ["ingest-tokens"] });
		},
		onError: (err: Error) => toast.error(err.message),
	});
	const deleteSessions = useMutation({
		mutationFn: () => api.deleteAgentSessions({ ingestTokenId: token.id }),
		onSuccess: () => {
			close();
			toast.success(t("settings.devices.sessionsDeleted"));
			queryClient.invalidateQueries({ queryKey: ["ingest-tokens"] });
			queryClient.invalidateQueries({ queryKey: ["agent-sessions"] });
			queryClient.invalidateQueries({ queryKey: ["agent-session-summary"] });
			queryClient.invalidateQueries({ queryKey: ["work-entry-links"] });
		},
		onError: (err: Error) =>
			toast.error(
				isArchivedWorkspaceRefusal(err)
					? t("settings.devices.deleteSessionsArchived")
					: err.message,
			),
	});

	const device = token.kind === "machine";
	const revoked = token.revokedAt !== null;
	const facts = [
		device
			? t("settings.devices.signedInOn", { date: dates.date(token.createdAt) })
			: t("settings.devices.expires", {
					date: token.expiresAt
						? dates.date(token.expiresAt)
						: t("settings.devices.noExpiry"),
				}),
		t("settings.devices.lastUsed", {
			when: token.lastUsedAt ? dates.timestamp(token.lastUsedAt) : "—",
		}),
		t("settings.devices.sessions", { count: token.sessionCount }),
	];

	return (
		<>
			<CredentialRow
				icon={device ? <LaptopIcon /> : <ServerIcon />}
				name={token.machineName}
				pills={
					<>
						{token.access && !revoked && <AccessPill access={token.access} />}
						{revoked && (
							<StatusPill tone="off">
								{t("settings.devices.revokedBadge")}
							</StatusPill>
						)}
						{!revoked && isExpired(token.expiresAt) && (
							<StatusPill tone="warn">
								{t("settings.devices.expired")}
							</StatusPill>
						)}
					</>
				}
				meta={facts.join(" · ")}
				menu={
					<RowMenu
						items={[
							!revoked &&
								token.access && {
									label: t("settings.devices.changeAccess"),
									onSelect: () => setDialog("access"),
								},
							{
								label: device
									? t("settings.devices.deleteDeviceSessions")
									: t("settings.devices.deleteTokenSessions"),
								danger: true,
								disabled: token.sessionCount === 0,
								onSelect: () => setDialog("delete"),
							},
							!revoked && "-",
							!revoked && {
								label: t("settings.devices.revoke"),
								danger: true,
								onSelect: () => setDialog("revoke"),
							},
						]}
					/>
				}
			/>
			{token.access && token.scopes && (
				<CredentialAccessDialog
					open={dialog === "access"}
					onOpenChange={(open) => setDialog(open ? "access" : null)}
					name={token.machineName}
					access={token.access}
					admin={token.scopes.includes("admin")}
					queryKey="ingest-tokens"
					sendsActivity
					save={(access) => api.updateIngestTokenAccess(token.id, { access })}
				/>
			)}
			<ConfirmDialog
				open={dialog === "revoke"}
				onOpenChange={(open) => !open && close()}
				title={t("settings.devices.revokeTitle", { name: token.machineName })}
				description={t("settings.devices.revokeDescription")}
				confirmLabel={t("settings.devices.revoke")}
				pending={revoke.isPending}
				onConfirm={() => revoke.mutate()}
			/>
			<ConfirmDialog
				open={dialog === "delete"}
				onOpenChange={(open) => !open && close()}
				title={t("settings.devices.deleteSessionsTitle", {
					name: token.machineName,
					count: token.sessionCount,
				})}
				description={t("settings.devices.deleteSessionsDescription")}
				confirmLabel={t("settings.devices.delete")}
				pending={deleteSessions.isPending}
				onConfirm={() => deleteSessions.mutate()}
			/>
		</>
	);
}

/** An app the user allowed through OAuth, such as an MCP client. */
function AppRow({ app }: { app: ConnectedApp }) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const dates = useSettingsDates();
	const [dialog, setDialog] = useState<"access" | "revoke" | null>(null);
	const name = app.name ?? app.clientHost ?? app.clientId;
	const revoke = useMutation({
		mutationFn: () => api.revokeConnectedApp(app.id),
		onSuccess: async () => {
			setDialog(null);
			toast.success(t("settings.devices.revoked"));
			await queryClient.invalidateQueries({ queryKey: ["connected-apps"] });
		},
		onError: (err: Error) => toast.error(err.message),
	});
	const facts = [
		app.name && app.clientHost,
		t("settings.devices.approvedOn", { date: dates.date(app.createdAt) }),
		t("settings.devices.lastUsed", {
			when: app.lastUsedAt ? dates.timestamp(app.lastUsedAt) : "—",
		}),
	].filter(Boolean);

	return (
		<>
			<CredentialRow
				icon={<AppWindowIcon />}
				name={name}
				pills={
					<>
						<StatusPill>
							{app.scopes
								.map((scope) => t(`consent.scopes.${scope}.title`))
								.join(t("settings.devices.accessJoin"))}
						</StatusPill>
						<AccessPill access={app.access} />
					</>
				}
				meta={facts.join(" · ")}
				menu={
					<RowMenu
						items={[
							{
								label: t("settings.devices.changeAccess"),
								onSelect: () => setDialog("access"),
							},
							"-",
							{
								label: t("settings.devices.revoke"),
								danger: true,
								onSelect: () => setDialog("revoke"),
							},
						]}
					/>
				}
			/>
			<CredentialAccessDialog
				open={dialog === "access"}
				onOpenChange={(open) => setDialog(open ? "access" : null)}
				name={name}
				access={app.access}
				admin={app.scopes.includes("admin")}
				queryKey="connected-apps"
				save={(access) => api.updateConnectedAppAccess(app.id, { access })}
			/>
			<ConfirmDialog
				open={dialog === "revoke"}
				onOpenChange={(open) => !open && setDialog(null)}
				title={t("settings.devices.revokeTitle", { name })}
				description={t("settings.devices.revokeDescription")}
				confirmLabel={t("settings.devices.revoke")}
				pending={revoke.isPending}
				onConfirm={() => revoke.mutate()}
			/>
		</>
	);
}
