import { CircleHelpIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@/components/ui/tooltip";

/**
 * A mark beside a total that leaves out sessions of unknown usage: how many,
 * on hover or focus, so the total stays one line.
 */
export function UnknownMark({ count }: { count: number }) {
	const { t } = useTranslation();
	const label = t("projectPage.unknownSessions", { count });
	return (
		<Tooltip>
			<TooltipTrigger asChild>
				<button
					type="button"
					aria-label={label}
					onClick={(e) => e.stopPropagation()}
					className="text-muted-foreground hover:text-foreground inline-flex self-center"
				>
					<CircleHelpIcon aria-hidden className="size-3.5" />
				</button>
			</TooltipTrigger>
			<TooltipContent>{label}</TooltipContent>
		</Tooltip>
	);
}
