import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { MachinesCard } from "@/components/machines-card";
import { SettingsSection } from "@/components/settings-section";

export const Route = createFileRoute("/settings/machines")({
	component: MachinesSection,
});

function MachinesSection() {
	const { t } = useTranslation();
	return (
		<SettingsSection title={t("settings.nav.machines")}>
			<MachinesCard />
		</SettingsSection>
	);
}
