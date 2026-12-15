import {
	type CreatedOAuthApp,
	type OAuthApp,
	type OAuthAppKind,
	TOKEN_SCOPES,
	type TokenScope,
} from "@spantail/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { AppWindowIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import {
	CardNote,
	ConfirmDialog,
	EmptyRow,
	Field,
	RowIcon,
	RowMenu,
	SettingsCard,
	SettingsList,
	StatusPill,
	useSettingsDates,
} from "@/components/settings-kit";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/settings/oauth-apps")({
	component: OAuthAppsPage,
});

/** The credentials shown once: a new app's client ID and secret, or a new secret. */
interface ShownCredentials {
	name: string;
	clientId: string;
	clientSecret: string | null;
}

/**
 * The apps an instance admin registers so integrations and scripts can call
 * the REST API as the people who approve them.
 */
function OAuthAppsPage() {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const dates = useSettingsDates();
	const [registering, setRegistering] = useState(false);
	const [shown, setShown] = useState<ShownCredentials | null>(null);
	const [deleting, setDeleting] = useState<OAuthApp | null>(null);

	const apps = useQuery({
		queryKey: ["oauth-apps"],
		queryFn: () => api.listOAuthApps(),
	});
	const rotate = useMutation({
		mutationFn: (app: OAuthApp) => api.rotateOAuthAppSecret(app.clientId),
		onSuccess: ({ clientSecret }, app) =>
			setShown({ name: app.name, clientId: app.clientId, clientSecret }),
		onError: (err: Error) => toast.error(err.message),
	});
	const remove = useMutation({
		mutationFn: (clientId: string) => api.deleteOAuthApp(clientId),
		onSuccess: async () => {
			setDeleting(null);
			await queryClient.invalidateQueries({ queryKey: ["oauth-apps"] });
			toast.success(t("settings.oauthApps.deleted"));
		},
	});

	const rows = apps.data ?? [];
	return (
		<SettingsCard
			title={t("settings.oauthApps.apps")}
			action={
				<Button
					variant="outline"
					size="sm"
					onClick={() => setRegistering(true)}
				>
					<PlusIcon />
					{t("settings.oauthApps.registerAction")}
				</Button>
			}
		>
			<SettingsList>
				{apps.isSuccess && rows.length === 0 && (
					<EmptyRow>{t("settings.oauthApps.empty")}</EmptyRow>
				)}
				{rows.map((app) => (
					<li key={app.clientId} className="flex items-center gap-3 py-3">
						<RowIcon>
							<AppWindowIcon />
						</RowIcon>
						<span className="min-w-0 flex-1">
							<span className="block truncate text-sm font-medium">
								{app.name}
							</span>
							<span
								className="text-muted-foreground block truncate text-xs"
								title={app.clientId}
							>
								{t(`settings.oauthApps.kinds.${app.kind}.title`)} ·{" "}
								{t("settings.oauthApps.registeredOn", {
									date: dates.date(app.createdAt),
								})}{" "}
								·{" "}
								{t("settings.oauthApps.approvals", {
									count: app.approvalCount,
								})}
							</span>
						</span>
						<span className="flex gap-1">
							{app.scopes.map((scope) => (
								<StatusPill key={scope} tone="muted">
									{t(`consent.scopes.${scope}.title`)}
								</StatusPill>
							))}
						</span>
						<RowMenu
							items={[
								app.kind === "server" && {
									label: t("settings.oauthApps.newSecretAction"),
									disabled: rotate.isPending,
									onSelect: () => rotate.mutate(app),
								},
								app.kind === "server" && "-",
								{
									label: t("settings.oauthApps.deleteAction"),
									danger: true,
									onSelect: () => setDeleting(app),
								},
							]}
						/>
					</li>
				))}
			</SettingsList>
			<CardNote>{t("settings.oauthApps.note")}</CardNote>
			{registering && (
				<RegisterAppDialog
					onClose={() => setRegistering(false)}
					onRegistered={(app) => {
						setRegistering(false);
						setShown({
							name: app.name,
							clientId: app.clientId,
							clientSecret: app.clientSecret,
						});
					}}
				/>
			)}
			<CredentialsDialog shown={shown} onClose={() => setShown(null)} />
			<ConfirmDialog
				open={Boolean(deleting)}
				onOpenChange={(open) => !open && setDeleting(null)}
				title={t("settings.oauthApps.deleteTitle", { name: deleting?.name })}
				description={t("settings.oauthApps.deleteDescription")}
				confirmLabel={t("settings.oauthApps.deleteConfirm")}
				pending={remove.isPending}
				error={remove.error?.message}
				onConfirm={() => deleting && remove.mutate(deleting.clientId)}
			/>
		</SettingsCard>
	);
}

const DEFAULT_SCOPES: TokenScope[] = ["read", "write"];

function RegisterAppDialog({
	onClose,
	onRegistered,
}: {
	onClose: () => void;
	onRegistered: (app: CreatedOAuthApp) => void;
}) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const [name, setName] = useState("");
	const [kind, setKind] = useState<OAuthAppKind>("server");
	const [redirectUris, setRedirectUris] = useState("");
	const [scopes, setScopes] = useState<Set<TokenScope>>(
		() => new Set(DEFAULT_SCOPES),
	);
	const uris = redirectUris
		.split("\n")
		.map((uri) => uri.trim())
		.filter(Boolean);

	const create = useMutation({
		mutationFn: () =>
			api.createOAuthApp({
				name: name.trim(),
				kind,
				redirectUris: kind === "server" ? uris : [],
				scopes: TOKEN_SCOPES.filter((scope) => scopes.has(scope)),
			}),
		onSuccess: async (app) => {
			await queryClient.invalidateQueries({ queryKey: ["oauth-apps"] });
			onRegistered(app);
		},
	});

	const valid =
		name.trim().length > 0 &&
		scopes.size > 0 &&
		(kind === "script" || uris.length > 0);

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent size="lg">
				<form
					className="flex flex-col gap-4"
					onSubmit={(e) => {
						e.preventDefault();
						if (valid) create.mutate();
					}}
				>
					<DialogHeader>
						<DialogTitle>{t("settings.oauthApps.registerTitle")}</DialogTitle>
						<DialogDescription>
							{t("settings.oauthApps.registerDescription")}
						</DialogDescription>
					</DialogHeader>
					<Field id="oa-name" label={t("settings.oauthApps.name")}>
						<Input
							id="oa-name"
							autoFocus
							value={name}
							maxLength={100}
							onChange={(e) => setName(e.target.value)}
						/>
					</Field>
					<div
						className="flex flex-col gap-1.5"
						role="radiogroup"
						aria-label={t("settings.oauthApps.kind")}
					>
						<span className="text-sm font-medium">
							{t("settings.oauthApps.kind")}
						</span>
						{(["server", "script"] as const).map((value) => (
							<label
								key={value}
								className={cn(
									"flex cursor-pointer items-start gap-2.5 rounded-lg border p-3",
									kind === value ? "border-foreground" : "border-border",
								)}
							>
								<input
									type="radio"
									name="oa-kind"
									className="mt-1"
									checked={kind === value}
									onChange={() => setKind(value)}
								/>
								<span>
									<span className="block text-sm font-medium">
										{t(`settings.oauthApps.kinds.${value}.title`)}
									</span>
									<span className="text-muted-foreground block text-xs">
										{t(`settings.oauthApps.kinds.${value}.description`)}
									</span>
								</span>
							</label>
						))}
					</div>
					{kind === "server" && (
						<Field
							id="oa-url"
							label={t("settings.oauthApps.redirectUris")}
							hint={t("settings.oauthApps.redirectUrisHint")}
						>
							<Textarea
								id="oa-url"
								rows={2}
								className="font-mono"
								placeholder="https://example.com/callback"
								value={redirectUris}
								onChange={(e) => setRedirectUris(e.target.value)}
							/>
						</Field>
					)}
					<div className="flex flex-col gap-1.5">
						<span className="text-sm font-medium">
							{t("settings.oauthApps.scopes")}
						</span>
						<div className="flex gap-4 text-sm">
							{TOKEN_SCOPES.map((scope) => (
								<Label key={scope} className="font-normal">
									<Checkbox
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
									{t(`consent.scopes.${scope}.title`)}
								</Label>
							))}
						</div>
						<p className="text-muted-foreground text-xs">
							{t("settings.oauthApps.scopesHint")}
						</p>
					</div>
					{create.error && (
						<p className="text-destructive text-sm">{create.error.message}</p>
					)}
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>
							{t("settings.cancel")}
						</Button>
						<Button type="submit" disabled={!valid || create.isPending}>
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
		<Dialog open={shown !== null} onOpenChange={(open) => !open && onClose()}>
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
					<Button onClick={onClose}>{t("settings.done")}</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

function CopyField({ label, value }: { label: string; value: string }) {
	const { t } = useTranslation();
	return (
		<div className="flex flex-col gap-1.5">
			<Label>{label}</Label>
			<div className="flex items-center gap-2">
				<code className="border-border bg-muted/40 flex-1 overflow-x-auto rounded-lg border px-3 py-2 font-mono text-xs">
					{value}
				</code>
				<Button
					variant="outline"
					size="sm"
					onClick={async () => {
						await navigator.clipboard.writeText(value);
						toast.success(t("settings.copied"));
					}}
				>
					{t("settings.copy")}
				</Button>
			</div>
		</div>
	);
}
