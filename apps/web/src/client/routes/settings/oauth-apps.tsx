import {
	type CreatedOAuthApp,
	type OAuthApp,
	type OAuthAppKind,
	type TokenScope,
	todayInTimezone,
} from "@spantail/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { CheckIcon, CopyIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { CONSENT_SCOPES } from "@/components/consent-form";
import { SettingsSection } from "@/components/settings-section";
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
import { Checkbox } from "@/components/ui/checkbox";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useUserTimezone } from "@/hooks/use-user-timezone";
import { api } from "@/lib/api";
import { formatInstantDate } from "@/lib/format";

export const Route = createFileRoute("/settings/oauth-apps")({
	component: OAuthAppsSection,
});

/**
 * Settings → System → OAuth apps: the apps an instance admin registers so
 * integrations and scripts can call the REST API as the people who approve
 * them.
 */
function OAuthAppsSection() {
	const { t } = useTranslation();
	return (
		<SettingsSection title={t("settings.nav.oauthApps")}>
			<OAuthAppsContent />
		</SettingsSection>
	);
}

function OAuthAppsContent() {
	const { t } = useTranslation();
	const me = useQuery({ queryKey: ["me"], queryFn: () => api.me() });

	if (me.isPending) {
		return <p className="text-muted-foreground text-sm">{t("app.loading")}</p>;
	}
	if (!me.data?.user.isAdmin) {
		return (
			<Card>
				<CardHeader>
					<CardTitle className="font-heading text-base">
						{t("settings.nav.oauthApps")}
					</CardTitle>
					<CardDescription>{t("settings.systemAdminOnly")}</CardDescription>
				</CardHeader>
			</Card>
		);
	}
	return <OAuthAppsCard />;
}

/** The credentials shown once: a new app's client ID and secret, or a new secret. */
interface ShownCredentials {
	name: string;
	clientId: string;
	clientSecret: string | null;
}

function OAuthAppsCard() {
	const { t, i18n } = useTranslation();
	const timezone = useUserTimezone();
	const today = todayInTimezone(timezone);
	const queryClient = useQueryClient();
	const [shown, setShown] = useState<ShownCredentials | null>(null);
	const [pendingDelete, setPendingDelete] = useState<OAuthApp | null>(null);

	const apps = useQuery({
		queryKey: ["oauth-apps"],
		queryFn: () => api.listOAuthApps(),
	});
	const rotate = useMutation({
		mutationFn: (app: OAuthApp) => api.rotateOAuthAppSecret(app.clientId),
		onSuccess: ({ clientSecret }, app) =>
			setShown({ name: app.name, clientId: app.clientId, clientSecret }),
	});
	const remove = useMutation({
		mutationFn: (clientId: string) => api.deleteOAuthApp(clientId),
		onSuccess: async () => {
			setPendingDelete(null);
			await queryClient.invalidateQueries({ queryKey: ["oauth-apps"] });
		},
	});

	return (
		<Card>
			<CardHeader>
				<CardTitle className="font-heading text-base">
					{t("settings.oauthApps.title")}
				</CardTitle>
				<CardDescription>{t("settings.oauthApps.description")}</CardDescription>
				<CardAction>
					<RegisterAppDialog
						onRegistered={(app) =>
							setShown({
								name: app.name,
								clientId: app.clientId,
								clientSecret: app.clientSecret,
							})
						}
					/>
				</CardAction>
			</CardHeader>
			<CardContent>
				{apps.data?.length === 0 ? (
					<p className="text-muted-foreground text-sm">
						{t("settings.oauthApps.empty")}
					</p>
				) : (
					<Table className="[&_td]:px-3 [&_td]:py-2.5 [&_th]:px-3">
						<TableHeader>
							<TableRow>
								<TableHead>{t("settings.oauthApps.name")}</TableHead>
								<TableHead>{t("settings.oauthApps.kind")}</TableHead>
								<TableHead>{t("settings.oauthApps.scopes")}</TableHead>
								<TableHead>{t("settings.oauthApps.registered")}</TableHead>
								<TableHead className="text-right">
									{t("settings.oauthApps.approvals")}
								</TableHead>
								<TableHead />
							</TableRow>
						</TableHeader>
						<TableBody>
							{(apps.data ?? []).map((app) => (
								<TableRow key={app.clientId}>
									<TableCell>
										<span className="flex min-w-0 flex-col">
											<span>{app.name}</span>
											<code className="text-muted-foreground text-xs">
												{app.clientId}
											</code>
										</span>
									</TableCell>
									<TableCell>
										<Badge variant="outline">
											{t(`settings.oauthApps.kinds.${app.kind}.title`)}
										</Badge>
									</TableCell>
									<TableCell className="text-muted-foreground">
										{app.scopes
											.map((scope) => t(`consent.scopes.${scope}.title`))
											.join(", ")}
									</TableCell>
									<TableCell className="text-muted-foreground">
										{formatInstantDate(app.createdAt, i18n.language, timezone, {
											now: today,
										})}
									</TableCell>
									<TableCell className="text-right tabular-nums">
										{app.approvalCount}
									</TableCell>
									<TableCell className="text-right whitespace-nowrap">
										{app.kind === "server" && (
											<Button
												variant="ghost"
												size="sm"
												disabled={rotate.isPending}
												onClick={() => rotate.mutate(app)}
											>
												{t("settings.oauthApps.newSecretAction")}
											</Button>
										)}
										<Button
											variant="ghost"
											size="sm"
											className="text-destructive hover:text-destructive"
											onClick={() => setPendingDelete(app)}
										>
											{t("settings.oauthApps.deleteAction")}
										</Button>
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				)}
				{rotate.error && (
					<p className="text-destructive mt-2 text-sm">
						{rotate.error.message}
					</p>
				)}
			</CardContent>
			<CredentialsDialog shown={shown} onClose={() => setShown(null)} />
			<AlertDialog
				open={pendingDelete !== null}
				onOpenChange={(open) => {
					if (!open) setPendingDelete(null);
				}}
			>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>
							{t("settings.oauthApps.deleteTitle", {
								name: pendingDelete?.name ?? "",
							})}
						</AlertDialogTitle>
						<AlertDialogDescription>
							{t("settings.oauthApps.deleteDescription", {
								count: pendingDelete?.approvalCount ?? 0,
							})}
						</AlertDialogDescription>
					</AlertDialogHeader>
					{remove.error && (
						<p className="text-destructive text-sm">{remove.error.message}</p>
					)}
					<AlertDialogFooter>
						<AlertDialogCancel>{t("settings.cancelAction")}</AlertDialogCancel>
						<AlertDialogAction
							className={buttonVariants({ variant: "destructive" })}
							disabled={remove.isPending}
							onClick={(e) => {
								e.preventDefault();
								if (pendingDelete) remove.mutate(pendingDelete.clientId);
							}}
						>
							{t("settings.oauthApps.deleteConfirm")}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</Card>
	);
}

const DEFAULT_SCOPES: TokenScope[] = ["read", "write"];

function RegisterAppDialog({
	onRegistered,
}: {
	onRegistered: (app: CreatedOAuthApp) => void;
}) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const [open, setOpen] = useState(false);
	const [name, setName] = useState("");
	const [kind, setKind] = useState<OAuthAppKind>("server");
	const [redirectUris, setRedirectUris] = useState("");
	const [scopes, setScopes] = useState<Set<TokenScope>>(
		() => new Set(DEFAULT_SCOPES),
	);

	const create = useMutation({
		mutationFn: () =>
			api.createOAuthApp({
				name,
				kind,
				redirectUris:
					kind === "server"
						? redirectUris
								.split("\n")
								.map((uri) => uri.trim())
								.filter(Boolean)
						: [],
				scopes: CONSENT_SCOPES.filter((scope) => scopes.has(scope)),
			}),
		onSuccess: async (app) => {
			await queryClient.invalidateQueries({ queryKey: ["oauth-apps"] });
			onOpenChange(false);
			onRegistered(app);
		},
	});

	function onOpenChange(next: boolean) {
		setOpen(next);
		if (!next) {
			setName("");
			setKind("server");
			setRedirectUris("");
			setScopes(new Set(DEFAULT_SCOPES));
			create.reset();
		}
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<Button variant="outline" size="sm" onClick={() => setOpen(true)}>
				{t("settings.oauthApps.registerAction")}
			</Button>
			<DialogContent size="lg">
				<form
					className="flex flex-col gap-4"
					onSubmit={(e) => {
						e.preventDefault();
						create.mutate();
					}}
				>
					<DialogHeader>
						<DialogTitle>{t("settings.oauthApps.registerTitle")}</DialogTitle>
						<DialogDescription>
							{t("settings.oauthApps.registerDescription")}
						</DialogDescription>
					</DialogHeader>
					<div className="flex flex-col gap-2">
						<Label htmlFor="oauth-app-name">
							{t("settings.oauthApps.name")}
						</Label>
						<Input
							id="oauth-app-name"
							value={name}
							maxLength={100}
							onChange={(e) => setName(e.target.value)}
							required
						/>
					</div>
					<div className="flex flex-col gap-2">
						<Label>{t("settings.oauthApps.kind")}</Label>
						<Select
							value={kind}
							onValueChange={(value) => setKind(value as OAuthAppKind)}
						>
							<SelectTrigger>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{(["server", "script"] as const).map((value) => (
									<SelectItem key={value} value={value}>
										{t(`settings.oauthApps.kinds.${value}.title`)}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
						<p className="text-muted-foreground text-xs">
							{t(`settings.oauthApps.kinds.${kind}.description`)}
						</p>
					</div>
					{kind === "server" && (
						<div className="flex flex-col gap-2">
							<Label htmlFor="oauth-app-redirects">
								{t("settings.oauthApps.redirectUris")}
							</Label>
							<Textarea
								id="oauth-app-redirects"
								value={redirectUris}
								onChange={(e) => setRedirectUris(e.target.value)}
								placeholder="https://app.example.com/oauth/callback"
								required
							/>
							<p className="text-muted-foreground text-xs">
								{t("settings.oauthApps.redirectUrisHint")}
							</p>
						</div>
					)}
					<div className="flex flex-col gap-3">
						<Label>{t("settings.oauthApps.scopes")}</Label>
						{CONSENT_SCOPES.map((scope) => (
							<div key={scope} className="flex items-start gap-2">
								<Checkbox
									id={`oauth-app-scope-${scope}`}
									checked={scopes.has(scope)}
									onCheckedChange={(checked) =>
										setScopes((current) => {
											const next = new Set(current);
											if (checked === true) next.add(scope);
											else next.delete(scope);
											return next;
										})
									}
								/>
								<Label
									htmlFor={`oauth-app-scope-${scope}`}
									className="flex flex-col items-start gap-0.5 font-normal"
								>
									<span className="font-medium">
										{t(`consent.scopes.${scope}.title`)}
									</span>
									<span className="text-muted-foreground text-xs">
										{t(`consent.scopes.${scope}.description`)}
									</span>
								</Label>
							</div>
						))}
						<p className="text-muted-foreground text-xs">
							{t("settings.oauthApps.scopesHint")}
						</p>
					</div>
					{create.error && (
						<p className="text-destructive text-sm">{create.error.message}</p>
					)}
					<DialogFooter>
						<DialogClose asChild>
							<Button type="button" variant="outline">
								{t("settings.cancelAction")}
							</Button>
						</DialogClose>
						<Button
							type="submit"
							disabled={create.isPending || scopes.size === 0}
						>
							{t("settings.oauthApps.registerSubmit")}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

/** Shows a client ID, and a server app's secret this once. */
function CredentialsDialog({
	shown,
	onClose,
}: {
	shown: ShownCredentials | null;
	onClose: () => void;
}) {
	const { t } = useTranslation();
	return (
		<Dialog
			open={shown !== null}
			onOpenChange={(open) => {
				if (!open) onClose();
			}}
		>
			<DialogContent size="lg">
				<DialogHeader>
					<DialogTitle>
						{t("settings.oauthApps.credentialsTitle", {
							name: shown?.name ?? "",
						})}
					</DialogTitle>
					<DialogDescription>
						{shown?.clientSecret
							? t("settings.oauthApps.secretOnce")
							: t("settings.oauthApps.noSecret")}
					</DialogDescription>
				</DialogHeader>
				{shown && (
					<div className="flex flex-col gap-3">
						<CopyField
							label={t("settings.oauthApps.clientId")}
							value={shown.clientId}
						/>
						{shown.clientSecret && (
							<CopyField
								label={t("settings.oauthApps.clientSecret")}
								value={shown.clientSecret}
							/>
						)}
					</div>
				)}
				<DialogFooter>
					<DialogClose asChild>
						<Button>{t("settings.oauthApps.doneAction")}</Button>
					</DialogClose>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

function CopyField({ label, value }: { label: string; value: string }) {
	const { t } = useTranslation();
	const [copied, setCopied] = useState(false);
	return (
		<div className="flex flex-col gap-1.5">
			<Label>{label}</Label>
			<div className="flex items-center gap-2">
				<code className="bg-muted flex-1 overflow-x-auto rounded-md p-2 text-xs">
					{value}
				</code>
				<Button
					variant="outline"
					size="icon"
					aria-label={t("settings.oauthApps.copyAction")}
					onClick={async () => {
						await navigator.clipboard.writeText(value);
						setCopied(true);
					}}
				>
					{copied ? <CheckIcon /> : <CopyIcon />}
				</Button>
			</div>
		</div>
	);
}
