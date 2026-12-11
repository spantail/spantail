import {
	type CredentialAccess,
	type TokenScope,
	todayInTimezone,
} from "@spantail/core";
import { SpantailApiError } from "@spantail/sdk";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { CredentialAccessDialog } from "@/components/credential-access-dialog";
import { describeCredentialAccess } from "@/components/credential-access-picker";
import { EnvironmentTokenDialog } from "@/components/environment-token-dialog";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
	Card,
	CardAction,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { useUserTimezone } from "@/hooks/use-user-timezone";
import { api } from "@/lib/api";
import { formatInstantDate, formatTimestamp } from "@/lib/format";

/**
 * Whether a session delete was refused because a target session is in an
 * archived workspace — the API's only 409 for this request.
 */
export function isArchivedWorkspaceRefusal(err: unknown): boolean {
	return (
		err instanceof SpantailApiError &&
		err.status === 409 &&
		err.code === "conflict"
	);
}

/** Whether a token's expiry has passed; such a token is rejected like a revoked one. */
function isExpired(expiresAt: string | null, now = Date.now()): boolean {
	return expiresAt !== null && Date.parse(expiresAt) <= now;
}

/**
 * What a credential may do and reach: its scopes, then All or its selected
 * workspaces and projects, marked when none of them is reachable any more.
 */
function CredentialAccessSummary({
	scopes,
	access,
}: {
	scopes: TokenScope[];
	access: CredentialAccess;
}) {
	const { t } = useTranslation();
	return (
		<span className="flex flex-col gap-0.5 text-xs">
			<span>
				{scopes.map((scope) => t(`consent.scopes.${scope}.title`)).join(", ")}
			</span>
			<span className="text-muted-foreground flex flex-wrap items-center gap-1">
				{describeCredentialAccess(access, t)}
				{access.mode === "selected" && access.reachesNothing && (
					<Badge variant="secondary">
						{t("credentialAccess.reachesNothing")}
					</Badge>
				)}
			</span>
		</span>
	);
}

/**
 * The user's signed-in devices (user ingest tokens) — signed-in machines and
 * the environment tokens the user issued — each revocable, with the sessions
 * each one sent. Revoked ones stay listed while they still carry sessions, so
 * what a lost machine sent can be deleted after revoking it. The apps the user
 * approved through OAuth (connected apps) are listed and revoked in the same
 * list, so everything signed in to Spantail as the user is in one place.
 */
export function MachinesCard() {
	const { t, i18n } = useTranslation();
	const timezone = useUserTimezone();
	const today = todayInTimezone(timezone);
	const queryClient = useQueryClient();

	const machines = useQuery({
		queryKey: ["ingest-tokens"],
		queryFn: () => api.listIngestTokens({ includeRevoked: true }),
	});
	const revoke = useMutation({
		mutationFn: (id: string) => api.revokeIngestToken(id),
		onSuccess: () =>
			queryClient.invalidateQueries({ queryKey: ["ingest-tokens"] }),
	});
	const apps = useQuery({
		queryKey: ["connected-apps"],
		queryFn: () => api.listConnectedApps(),
	});
	const revokeApp = useMutation({
		mutationFn: (id: string) => api.revokeConnectedApp(id),
		onSuccess: () =>
			queryClient.invalidateQueries({ queryKey: ["connected-apps"] }),
	});
	// The machine whose sessions the open confirmation is about (null: closed).
	const [pendingDelete, setPendingDelete] = useState<{
		id: string;
		machineName: string;
		sessionCount: number;
	} | null>(null);
	const deleteSessions = useMutation({
		mutationFn: (ingestTokenId: string) =>
			api.deleteAgentSessions({ ingestTokenId }),
		onSuccess: ({ count }) => {
			toast.success(t("settings.machines.deletedToast", { count }));
			setPendingDelete(null);
			queryClient.invalidateQueries({ queryKey: ["ingest-tokens"] });
			queryClient.invalidateQueries({ queryKey: ["agent-sessions"] });
			queryClient.invalidateQueries({ queryKey: ["agent-session-summary"] });
			queryClient.invalidateQueries({ queryKey: ["work-entry-links"] });
		},
		onError: (err: Error) =>
			toast.error(
				isArchivedWorkspaceRefusal(err)
					? t("settings.machines.deleteSessionsArchived")
					: err.message,
			),
	});

	return (
		<Card>
			<CardHeader>
				<CardTitle className="font-heading text-base">
					{t("settings.machines.title")}
				</CardTitle>
				<CardDescription>{t("settings.machines.description")}</CardDescription>
				<CardAction>
					<EnvironmentTokenDialog />
				</CardAction>
			</CardHeader>
			<CardContent>
				{machines.data?.length === 0 && apps.data?.length === 0 ? (
					<p className="text-muted-foreground text-sm">
						{t("settings.machines.empty")}
					</p>
				) : (
					<Table className="[&_td]:px-3 [&_td]:py-2.5 [&_th]:px-3">
						<TableHeader>
							<TableRow>
								<TableHead>{t("settings.machines.machine")}</TableHead>
								<TableHead>{t("settings.machines.access")}</TableHead>
								<TableHead>{t("settings.machines.connected")}</TableHead>
								<TableHead>{t("settings.machines.lastUsed")}</TableHead>
								<TableHead>{t("settings.machines.expires")}</TableHead>
								<TableHead className="text-right">
									{t("settings.machines.sessions")}
								</TableHead>
								<TableHead />
							</TableRow>
						</TableHeader>
						<TableBody>
							{(machines.data ?? []).map((machine) => (
								<TableRow key={machine.id}>
									<TableCell>
										<span className="flex items-center gap-2">
											{machine.machineName}
											{machine.kind === "environment" && (
												<Badge variant="outline">
													{t("settings.machines.environmentBadge")}
												</Badge>
											)}
											{machine.revokedAt && (
												<Badge variant="secondary">
													{t("settings.machines.revoked")}
												</Badge>
											)}
										</span>
									</TableCell>
									<TableCell>
										{machine.scopes && machine.access && (
											<CredentialAccessSummary
												scopes={machine.scopes}
												access={machine.access}
											/>
										)}
									</TableCell>
									<TableCell className="text-muted-foreground">
										{formatInstantDate(
											machine.createdAt,
											i18n.language,
											timezone,
											{ now: today },
										)}
									</TableCell>
									<TableCell className="text-muted-foreground">
										{machine.lastUsedAt
											? formatTimestamp(
													machine.lastUsedAt,
													i18n.language,
													timezone,
													{ now: today },
												)
											: t("settings.machines.never")}
									</TableCell>
									<TableCell className="text-muted-foreground">
										<span className="flex items-center gap-2">
											{machine.expiresAt
												? formatInstantDate(
														machine.expiresAt,
														i18n.language,
														timezone,
														{ now: today },
													)
												: t("settings.machines.noExpiry")}
											{!machine.revokedAt && isExpired(machine.expiresAt) && (
												<Badge variant="secondary">
													{t("settings.machines.expired")}
												</Badge>
											)}
										</span>
									</TableCell>
									<TableCell className="text-right tabular-nums">
										{machine.sessionCount}
									</TableCell>
									<TableCell className="text-right whitespace-nowrap">
										{machine.sessionCount > 0 && (
											<Button
												variant="ghost"
												size="sm"
												className="text-destructive hover:text-destructive"
												onClick={() => setPendingDelete(machine)}
											>
												{t("settings.machines.deleteSessionsAction")}
											</Button>
										)}
										{!machine.revokedAt && machine.scopes && machine.access && (
											<CredentialAccessDialog
												name={machine.machineName}
												access={machine.access}
												admin={machine.scopes.includes("admin")}
												queryKey="ingest-tokens"
												save={(access) =>
													api.updateIngestTokenAccess(machine.id, { access })
												}
											/>
										)}
										{!machine.revokedAt && (
											<Button
												variant="ghost"
												size="sm"
												disabled={revoke.isPending}
												onClick={() => revoke.mutate(machine.id)}
											>
												{t("settings.machines.revokeAction")}
											</Button>
										)}
									</TableCell>
								</TableRow>
							))}
							{(apps.data ?? []).map((app) => (
								<TableRow key={app.id}>
									<TableCell>
										<span className="flex items-center gap-2">
											<span className="flex min-w-0 flex-col">
												<span>{app.name ?? app.clientHost}</span>
												{app.name && app.clientHost && (
													<span className="text-muted-foreground text-xs">
														{app.clientHost}
													</span>
												)}
											</span>
											<Badge variant="outline">
												{t("settings.machines.appBadge")}
											</Badge>
										</span>
									</TableCell>
									<TableCell>
										<CredentialAccessSummary
											scopes={app.scopes}
											access={app.access}
										/>
									</TableCell>
									<TableCell className="text-muted-foreground">
										{formatInstantDate(app.createdAt, i18n.language, timezone, {
											now: today,
										})}
									</TableCell>
									<TableCell className="text-muted-foreground">
										{app.lastUsedAt
											? formatTimestamp(
													app.lastUsedAt,
													i18n.language,
													timezone,
													{
														now: today,
													},
												)
											: t("settings.machines.never")}
									</TableCell>
									<TableCell />
									<TableCell />
									<TableCell className="text-right whitespace-nowrap">
										<CredentialAccessDialog
											name={app.name ?? app.clientHost ?? app.clientId}
											access={app.access}
											admin={app.scopes.includes("admin")}
											queryKey="connected-apps"
											save={(access) =>
												api.updateConnectedAppAccess(app.id, { access })
											}
										/>
										<Button
											variant="ghost"
											size="sm"
											disabled={revokeApp.isPending}
											onClick={() => revokeApp.mutate(app.id)}
										>
											{t("settings.machines.revokeAction")}
										</Button>
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				)}
			</CardContent>
			<AlertDialog
				open={pendingDelete !== null}
				onOpenChange={(open) => {
					if (!open) setPendingDelete(null);
				}}
			>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>
							{t("settings.machines.deleteSessionsTitle", {
								machine: pendingDelete?.machineName ?? "",
							})}
						</AlertDialogTitle>
						<AlertDialogDescription>
							{t("settings.machines.deleteSessionsDescription", {
								count: pendingDelete?.sessionCount ?? 0,
							})}
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>
							{t("settings.machines.cancel")}
						</AlertDialogCancel>
						<AlertDialogAction
							className={buttonVariants({ variant: "destructive" })}
							disabled={deleteSessions.isPending}
							onClick={() => {
								if (pendingDelete) deleteSessions.mutate(pendingDelete.id);
							}}
						>
							{t("settings.machines.deleteSessionsConfirm")}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</Card>
	);
}
