import { Link } from "@tanstack/react-router";
import { ChartSplineIcon, FileChartColumnIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

/**
 * The user-scoped pages that span workspaces — Agent activity and Reports —
 * as links in the header's top-right corner (never in the sidebar).
 */
export function NavUserPages() {
	const { t } = useTranslation();
	const links = [
		{ to: "/activity", label: t("nav.agentActivity"), Icon: ChartSplineIcon },
		{ to: "/reports", label: t("nav.reports"), Icon: FileChartColumnIcon },
	] as const;
	return links.map(({ to, label, Icon }) => (
		<Button
			key={to}
			asChild
			variant="ghost"
			size="sm"
			className="h-8 text-muted-foreground text-xs"
		>
			<Link
				to={to}
				aria-label={label}
				activeProps={{ className: "bg-accent text-accent-foreground" }}
			>
				<Icon />
				<span className="hidden sm:inline">{label}</span>
			</Link>
		</Button>
	));
}
