import { BotIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

/**
 * The bot that ran a session, by the name it claimed. Everyone who can see
 * the session sees it.
 */
export function BotLabel({
	name,
	className,
}: {
	name: string;
	className?: string;
}) {
	const { t } = useTranslation();
	return (
		<span className={cn("inline-flex min-w-0 items-center gap-1", className)}>
			<BotIcon aria-hidden className="size-3 shrink-0" />
			<span className="truncate">{t("agentSessions.bot", { name })}</span>
		</span>
	);
}
