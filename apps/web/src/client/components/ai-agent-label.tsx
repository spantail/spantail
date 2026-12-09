import { type AiAgentSummary, aiAgentDisplayName } from "@spantail/core";

import { hueFromString, projectColor } from "@/lib/hue";
import { cn } from "@/lib/utils";

/**
 * An agent's color, picked from its id with the hue hash templates use, so it
 * is the same on every screen and for every viewer, and nothing is stored.
 */
export function aiAgentColor(id: string): string {
	return projectColor(hueFromString(id));
}

/** An agent's color dot and name. */
export function AiAgentLabel({
	agent,
	className,
}: {
	agent: AiAgentSummary;
	className?: string;
}) {
	return (
		<span className={cn("inline-flex min-w-0 items-center gap-1.5", className)}>
			<span
				aria-hidden
				className="size-2 shrink-0 rounded-full"
				style={{ backgroundColor: aiAgentColor(agent.id) }}
			/>
			<span className="truncate">{aiAgentDisplayName(agent)}</span>
		</span>
	);
}
