import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CheckIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { api } from "@/lib/api";
import { useSettingsWorkspace } from "@/lib/settings-workspace";
import { cn } from "@/lib/utils";

type GithubStepPage = "/settings/github-app" | "/settings/repositories";

/**
 * The two steps that set GitHub up for a workspace, each on its own settings
 * page and done by a different person: an instance admin registers the App,
 * and a workspace admin links repositories to projects. The same strip heads
 * both pages, with the current one underlined and the other a link away. Each
 * step draws its own line, so the current one still shows when they stack.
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
	const steps: {
		to: GithubStepPage;
		key: "app" | "repositories";
		done: boolean;
		canOpen: boolean;
	}[] = [
		{
			to: "/settings/github-app",
			key: "app",
			done: instance.data?.githubAppEnabled === true,
			canOpen: isAdmin,
		},
		{
			to: "/settings/repositories",
			key: "repositories",
			done: (mappings.data?.length ?? 0) > 0,
			canOpen: true,
		},
	];

	return (
		<nav aria-label={t("settings.githubSteps.label")}>
			<ol className="grid @lg:grid-cols-2">
				{steps.map((step, i) => {
					const current = step.to === here;
					const className = "relative block h-full pt-1 pr-4 pb-3";
					const body = (
						<>
							<span className="flex items-baseline gap-2">
								<span className="font-mono text-[#3f9ff2] text-xs font-semibold">
									{String(i + 1).padStart(2, "0")}
								</span>
								<span
									className={cn(
										"min-w-0 text-sm transition-colors",
										current
											? "text-foreground font-semibold"
											: "text-muted-foreground group-hover/step:text-foreground font-medium",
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
							<span
								aria-hidden="true"
								className={cn(
									"absolute inset-x-0 bottom-0",
									current ? "bg-foreground h-0.5" : "bg-border h-px",
								)}
							/>
						</>
					);
					return (
						<li key={step.to}>
							{current || !step.canOpen ? (
								<div
									aria-current={current ? "step" : undefined}
									className={className}
								>
									{body}
								</div>
							) : (
								<Link to={step.to} className={cn(className, "group/step")}>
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
