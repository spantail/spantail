import type { GithubAppStatus } from "@spantail/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { ExternalLinkIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { GithubSteps } from "@/components/github-steps";
import { GitHubIcon } from "@/components/provider-icons";
import {
	ConfirmDialog,
	EmptyRow,
	Field,
	SettingsCard,
	SettingsList,
	StatusPill,
} from "@/components/settings-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api";

export const Route = createFileRoute("/settings/github-app")({
	component: GithubAppPage,
});

// The instance's own GitHub App: register it via the Manifest flow, see it,
// and review where it is installed.
function GithubAppPage() {
	const { t } = useTranslation();
	const status = useQuery({
		queryKey: ["github-app"],
		queryFn: () => api.getGithubAppStatus(),
	});

	// The setup callback redirects here with ?github_error= on failure.
	useEffect(() => {
		const params = new URLSearchParams(window.location.search);
		const error = params.get("github_error");
		if (error) {
			toast.error(t("settings.githubApp.flowError", { code: error }));
			window.history.replaceState(null, "", window.location.pathname);
		}
	}, [t]);

	const app = status.data?.app;
	return (
		<>
			<GithubSteps here="/settings/github-app" />
			{status.data &&
				(app ? (
					<>
						<RegisteredCard
							app={app}
							installations={status.data.installations}
						/>
						<InstallationsCard
							slug={app.slug}
							installations={status.data.installations}
						/>
					</>
				) : (
					<RegisterCard />
				))}
		</>
	);
}

/** Posts the manifest to GitHub via a self-submitting form (the documented flow). */
function submitManifestForm(action: string, manifest: string): void {
	const form = document.createElement("form");
	form.method = "post";
	form.action = action;
	const field = document.createElement("input");
	field.type = "hidden";
	field.name = "manifest";
	field.value = manifest;
	form.appendChild(field);
	document.body.appendChild(form);
	form.submit();
}

function RegisterCard() {
	const { t } = useTranslation();
	const [ownerKind, setOwnerKind] = useState<"personal" | "org">("org");
	const [org, setOrg] = useState("");
	const register = useMutation({
		mutationFn: () =>
			api.createGithubAppManifest({
				owner: ownerKind === "org" ? org.trim() : null,
			}),
		onSuccess: ({ action, manifest }) => submitManifestForm(action, manifest),
		onError: (err: Error) => toast.error(err.message),
	});

	return (
		<SettingsCard
			title={t("settings.githubApp.registerTitle")}
			description={t("settings.githubApp.registerDescription")}
			onSubmit={() => register.mutate()}
		>
			<div className="grid max-w-md gap-4">
				<Field id="app-owner" label={t("settings.githubApp.owner")}>
					<Select
						value={ownerKind}
						onValueChange={(v) => setOwnerKind(v as "personal" | "org")}
					>
						<SelectTrigger id="app-owner" className="w-full">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="org">
								{t("settings.githubApp.ownerOrg")}
							</SelectItem>
							<SelectItem value="personal">
								{t("settings.githubApp.ownerPersonal")}
							</SelectItem>
						</SelectContent>
					</Select>
				</Field>
				{ownerKind === "org" && (
					<Field id="app-org" label={t("settings.githubApp.org")}>
						<Input
							id="app-org"
							className="font-mono"
							placeholder="my-org"
							value={org}
							onChange={(e) => setOrg(e.target.value)}
						/>
					</Field>
				)}
				<div>
					<Button
						type="submit"
						disabled={
							register.isPending || (ownerKind === "org" && org.trim() === "")
						}
					>
						<GitHubIcon decorative className="size-[15px]" />
						{t("settings.githubApp.register")}
					</Button>
				</div>
			</div>
		</SettingsCard>
	);
}

/** "Organization" or "Personal", from GitHub's account type. */
function useAccountKind() {
	const { t } = useTranslation();
	return (accountType: string) =>
		accountType === "Organization"
			? t("settings.githubApp.kindOrg")
			: t("settings.githubApp.kindPersonal");
}

function RegisteredCard({
	app,
	installations,
}: {
	app: NonNullable<GithubAppStatus["app"]>;
	installations: GithubAppStatus["installations"];
}) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const kindOf = useAccountKind();
	const [confirming, setConfirming] = useState(false);
	// The owner's kind is known once the App is installed on the owner itself.
	const ownerInstall = installations.find(
		(i) => i.accountLogin === app.ownerLogin,
	);

	const remove = useMutation({
		mutationFn: () => api.deleteGithubApp(),
		onSuccess: async () => {
			setConfirming(false);
			toast.success(t("settings.githubApp.removed"));
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: ["github-app"] }),
				queryClient.invalidateQueries({ queryKey: ["instance"] }),
			]);
		},
		onError: (err: Error) => toast.error(err.message),
	});

	return (
		<SettingsCard
			title={app.slug}
			action={
				<StatusPill tone="ok">{t("settings.githubApp.registered")}</StatusPill>
			}
		>
			<dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
				<dt className="text-muted-foreground">
					{t("settings.githubApp.owner")}
				</dt>
				<dd>
					{app.ownerLogin}
					{ownerInstall &&
						t("settings.githubApp.ownerKind", {
							kind: kindOf(ownerInstall.accountType),
						})}
				</dd>
				<dt className="text-muted-foreground">App ID</dt>
				<dd className="font-mono">{app.appId}</dd>
			</dl>
			<div className="mt-4 flex gap-2">
				<Button asChild variant="outline" size="sm">
					<a
						href={`https://github.com/apps/${app.slug}`}
						target="_blank"
						rel="noreferrer"
					>
						<ExternalLinkIcon />
						{t("settings.githubApp.open")}
					</a>
				</Button>
				<Button
					variant="ghost"
					size="sm"
					className="text-muted-foreground"
					onClick={() => setConfirming(true)}
				>
					{t("settings.githubApp.remove")}
				</Button>
			</div>
			<ConfirmDialog
				open={confirming}
				onOpenChange={setConfirming}
				title={t("settings.githubApp.removeTitle")}
				description={t("settings.githubApp.removeDescription")}
				confirmLabel={t("settings.githubApp.removeConfirm")}
				pending={remove.isPending}
				onConfirm={() => remove.mutate()}
			/>
		</SettingsCard>
	);
}

function InstallationsCard({
	slug,
	installations,
}: {
	slug: string;
	installations: GithubAppStatus["installations"];
}) {
	const { t } = useTranslation();
	const kindOf = useAccountKind();
	return (
		<SettingsCard
			title={t("settings.githubApp.installedOn")}
			description={t("settings.githubApp.installedOnDescription")}
		>
			<SettingsList>
				{installations.length === 0 && (
					<EmptyRow>
						{t("settings.githubApp.notInstalled")}{" "}
						<a
							className="text-foreground font-medium underline decoration-foreground/20 underline-offset-4"
							href={`https://github.com/apps/${slug}/installations/new`}
							target="_blank"
							rel="noreferrer"
						>
							{t("settings.githubApp.install")}
						</a>
					</EmptyRow>
				)}
				{installations.map((row) => (
					<li
						key={row.installationId}
						className="flex items-center gap-3 py-2.5 text-sm"
					>
						<GitHubIcon
							decorative
							className="text-muted-foreground size-[15px]"
						/>
						<span className="flex-1 font-medium">{row.accountLogin}</span>
						<span className="text-muted-foreground text-xs">
							{kindOf(row.accountType)}
						</span>
						{row.suspended && (
							<StatusPill tone="warn">
								{t("settings.githubApp.suspended")}
							</StatusPill>
						)}
					</li>
				))}
			</SettingsList>
		</SettingsCard>
	);
}
