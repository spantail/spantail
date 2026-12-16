import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronRightIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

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
import { useSettingsWorkspace } from "@/lib/settings-workspace";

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
	const { isAdmin } = useSettingsWorkspace();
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
					<BlankState
						title={t("settings.githubAccount.noAppTitle")}
						description={t(
							isAdmin
								? "settings.githubAccount.noAppAdminDescription"
								: "settings.githubAccount.noAppDescription",
						)}
					>
						{isAdmin && (
							<Button asChild size="sm">
								<Link to="/settings/github-app">
									{t("settings.githubAccount.goToApp")}
									<ChevronRightIcon />
								</Link>
							</Button>
						)}
					</BlankState>
				) : (
					<BlankState
						title={t("settings.githubAccount.notAddedTitle")}
						description={t("settings.githubAccount.notAddedDescription")}
					>
						<Button asChild size="sm">
							<a href="/api/github/connect">
								<GitHubIcon decorative />
								{t("settings.githubAccount.add")}
							</a>
						</Button>
					</BlankState>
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

/** No account added: why, and the one next step (if the viewer has one). */
function BlankState({
	title,
	description,
	children,
}: {
	title: string;
	description: string;
	children: React.ReactNode;
}) {
	return (
		<div className="flex flex-col items-center gap-1 px-4 py-6 text-center">
			<span className="bg-muted text-muted-foreground mb-2 flex size-10 items-center justify-center rounded-full">
				<GitHubIcon className="size-[18px]" decorative />
			</span>
			<p className="text-sm font-medium">{title}</p>
			<p className="text-muted-foreground max-w-sm text-sm">{description}</p>
			{children && <div className="mt-3">{children}</div>}
		</div>
	);
}
