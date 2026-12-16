import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { SettingsCard, StatusPill } from "@/components/settings-kit";
import { SpantailMark } from "@/components/spantail-mark";
import { api } from "@/lib/api";
import { docsUrl } from "@/lib/docs";

export const Route = createFileRoute("/settings/about")({
	component: AboutPage,
});

const REPO_URL = "https://github.com/spantail/spantail";

// Link to the matching GitHub Release for a clean `vX.Y.Z` build; off-tag
// builds (e.g. "v0.1.0-7-gfe9cc5b" or "unknown") have no exact release, so
// point at the releases list instead.
function releaseUrl(version: string): string {
	return /^v\d+\.\d+\.\d+$/.test(version)
		? `${REPO_URL}/releases/tag/${version}`
		: `${REPO_URL}/releases`;
}

const LINK =
	"text-foreground font-medium underline decoration-foreground/20 underline-offset-4";

function AboutPage() {
	const { t, i18n } = useTranslation();
	const version = __APP_VERSION__;
	// The update check is cached (long client staleTime + edge cache), so it
	// runs at most occasionally when this page is viewed.
	const instance = useQuery({
		queryKey: ["instance"],
		queryFn: () => api.getInstance(),
		staleTime: 60 * 60 * 1000,
	});
	const latest = instance.data?.updateAvailable
		? instance.data.latestVersion
		: null;

	return (
		<SettingsCard>
			<div className="flex items-center gap-3">
				<SpantailMark size={40} />
				<div>
					<p className="font-semibold">{t("app.name")}</p>
					<p className="text-muted-foreground text-sm">
						{t("settings.about.tagline")}
					</p>
				</div>
			</div>
			<dl className="border-border mt-5 grid grid-cols-[8rem_1fr] gap-y-2.5 border-t pt-4 text-sm">
				<dt className="text-muted-foreground">{t("settings.about.version")}</dt>
				<dd className="flex flex-wrap items-center gap-2">
					<span className="font-mono">{version}</span>
					{latest && (
						<StatusPill tone="warn">
							{t("settings.about.updateAvailable", { latest })}
						</StatusPill>
					)}
					<a
						href={releaseUrl(latest ?? version)}
						target="_blank"
						rel="noopener noreferrer"
						className={LINK}
					>
						{t("settings.about.releaseNotes")}
					</a>
				</dd>
				<dt className="text-muted-foreground">{t("settings.about.docs")}</dt>
				<dd>
					<a
						href={docsUrl(i18n.language, "")}
						target="_blank"
						rel="noopener noreferrer"
						className={LINK}
					>
						{t("settings.about.docsLink")}
					</a>
				</dd>
				<dt className="text-muted-foreground">
					{t("settings.about.copyright")}
				</dt>
				<dd>
					© {new Date().getFullYear()} {t("app.name")}
				</dd>
			</dl>
		</SettingsCard>
	);
}
