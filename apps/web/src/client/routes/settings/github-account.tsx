import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { GithubSteps } from "@/components/github-steps";
import { GitHubIcon } from "@/components/provider-icons";
import {
	CardNote,
	ConfirmDialog,
	SettingsCard,
	SettingsLink,
	useSettingsDates,
} from "@/components/settings-kit";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";

export const Route = createFileRoute("/settings/github-account")({
	component: GithubAccountPage,
});

/**
 * The member's GitHub account for work attribution: linked through the
 * instance App's user-authorization flow, it makes their @spantail comments
 * their work entries. Distinct from signing in with GitHub (Sign-in page).
 */
function GithubAccountPage() {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const dates = useSettingsDates();
	const [removing, setRemoving] = useState(false);
	const instance = useQuery({
		queryKey: ["instance"],
		queryFn: () => api.getInstance(),
	});
	const identity = useQuery({
		queryKey: ["github-identity"],
		queryFn: () => api.getGithubIdentity(),
	});

	// The add flow lands back here with ?github= status.
	useEffect(() => {
		const params = new URLSearchParams(window.location.search);
		const status = params.get("github");
		if (!status) return;
		window.history.replaceState(null, "", window.location.pathname);
		if (status === "linked") {
			toast.success(t("settings.saved"));
			void queryClient.invalidateQueries({ queryKey: ["github-identity"] });
		} else if (status === "already_linked") {
			toast.error(t("settings.githubAccount.alreadyLinked"));
		} else {
			toast.error(t("settings.githubAccount.error"));
		}
	}, [t, queryClient]);

	const remove = useMutation({
		mutationFn: () => api.disconnectGithubIdentity(),
		onSuccess: async () => {
			setRemoving(false);
			toast.success(t("settings.saved"));
			await queryClient.invalidateQueries({ queryKey: ["github-identity"] });
		},
		onError: (err: Error) => toast.error(err.message),
	});

	const appOn = instance.data?.githubAppEnabled === true;
	const linked = identity.data?.linked ? identity.data : null;

	return (
		<>
			<GithubSteps here="/settings/github-account" />
			<SettingsCard title={t("settings.githubAccount.yours")}>
				{instance.isPending || identity.isPending ? (
					<p className="text-muted-foreground text-sm">{t("app.loading")}</p>
				) : linked ? (
					// Shown even without the App, so a link can be removed after the
					// App is removed.
					<div className="flex items-center gap-3">
						<span className="bg-muted flex size-9 items-center justify-center rounded-full">
							<GitHubIcon className="size-[18px]" />
						</span>
						<span className="min-w-0 flex-1">
							<span className="block text-sm font-medium">@{linked.login}</span>
							<span className="text-muted-foreground block text-xs">
								{t("settings.addedOn", { date: dates.date(linked.linkedAt) })}
							</span>
						</span>
						<Button
							variant="outline"
							size="sm"
							onClick={() => setRemoving(true)}
						>
							{t("settings.githubAccount.remove")}
						</Button>
					</div>
				) : !appOn ? (
					<p className="text-muted-foreground text-sm">
						{t("settings.githubAccount.needsApp")}
					</p>
				) : (
					<div className="flex items-center justify-between gap-3">
						<p className="text-muted-foreground text-sm">
							{t("settings.githubAccount.notAdded")}
						</p>
						<Button asChild size="sm">
							<a href="/api/github/connect">
								<GitHubIcon />
								{t("settings.githubAccount.add")}
							</a>
						</Button>
					</div>
				)}
				<CardNote>
					{t("settings.githubAccount.signInNoteBefore")}
					<SettingsLink to="/settings/sign-in">
						{t("settings.pages.signIn.title")}
					</SettingsLink>
					{t("settings.githubAccount.signInNoteAfter")}
				</CardNote>
			</SettingsCard>
			<ConfirmDialog
				open={removing}
				onOpenChange={setRemoving}
				title={t("settings.githubAccount.removeTitle")}
				description={t("settings.githubAccount.removeDescription")}
				confirmLabel={t("settings.githubAccount.remove")}
				pending={remove.isPending}
				onConfirm={() => remove.mutate()}
			/>
		</>
	);
}
