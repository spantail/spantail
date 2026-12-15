import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CheckIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { api } from "@/lib/api";
import { useSettingsWorkspace } from "@/lib/settings-workspace";
import { cn } from "@/lib/utils";

type GithubStepPage =
	| "/settings/github-app"
	| "/settings/repositories"
	| "/settings/github-account";

/**
 * The three steps that make GitHub work with Spantail, each on its own
 * settings page and done by a different person: an instance admin registers
 * the App, a workspace admin links repositories to projects, and each person
 * adds their GitHub account. The same strip heads each of those pages, with
 * the current one framed and the others a link away.
 */
export function GithubSteps({ here }: { here: GithubStepPage }) {
	const { t } = useTranslation();
	const { selected, isAdmin } = useSettingsWorkspace();
	const instance = useQuery({
		queryKey: ["instance"],
		queryFn: () => api.getInstance(),
	});
	const mappings = useQuery({
		queryKey: ["github-mappings", selected?.id],
		queryFn: () => api.listGithubMappings(selected?.id ?? ""),
		enabled: Boolean(selected),
	});
	const identity = useQuery({
		queryKey: ["github-identity"],
		queryFn: () => api.getGithubIdentity(),
	});
	const appOn = instance.data?.githubAppEnabled === true;
	const steps: {
		to: GithubStepPage;
		key: "app" | "repositories" | "account";
		done: boolean;
		canOpen: boolean;
	}[] = [
		{ to: "/settings/github-app", key: "app", done: appOn, canOpen: isAdmin },
		{
			to: "/settings/repositories",
			key: "repositories",
			done: (mappings.data?.length ?? 0) > 0,
			canOpen: true,
		},
		{
			to: "/settings/github-account",
			key: "account",
			done: appOn && identity.data?.linked === true,
			canOpen: true,
		},
	];

	return (
		<nav
			aria-label={t("settings.githubSteps.label")}
			className="border-border bg-muted/30 rounded-xl border p-3"
		>
			<ol className="grid gap-2 @2xl:grid-cols-3">
				{steps.map((step, i) => {
					const current = step.to === here;
					const body = (
						<>
							<span className="flex items-center gap-2">
								<span className="font-mono text-[#3f9ff2] text-xs font-semibold">
									{String(i + 1).padStart(2, "0")}
								</span>
								<span
									className={cn(
										"min-w-0 text-sm",
										current ? "font-semibold" : "font-medium",
									)}
								>
									{t(`settings.githubSteps.${step.key}.title`)}
								</span>
							</span>
							<span className="text-muted-foreground mt-1 flex items-center gap-1.5 text-xs">
								{step.done ? (
									<>
										<CheckIcon className="size-3 text-emerald-600" />
										{t("settings.githubSteps.done")}
									</>
								) : (
									t("settings.githubSteps.notYet")
								)}
								<span aria-hidden="true">·</span>
								{t(`settings.githubSteps.${step.key}.who`)}
							</span>
						</>
					);
					return (
						<li key={step.to}>
							{current || !step.canOpen ? (
								<div
									aria-current={current ? "step" : undefined}
									className={cn(
										"h-full rounded-lg px-3 py-2.5",
										current
											? "border-border bg-background border shadow-sm"
											: "opacity-80",
									)}
								>
									{body}
								</div>
							) : (
								<Link
									to={step.to}
									className="hover:bg-background block h-full rounded-lg px-3 py-2.5 transition-colors"
								>
									{body}
								</Link>
							)}
						</li>
					);
				})}
			</ol>
		</nav>
	);
}
