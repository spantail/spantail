import { type AiAgentSummary, aiAgentDisplayName } from "@spantail/core";

import { AgentTypeIcon } from "@/components/agent-icon";
import { hueFromString, projectColor } from "@/lib/hue";
import { cn } from "@/lib/utils";

/**
 * An agent's color, picked from its id with the hue hash templates use, so it
 * is the same on every screen and for every viewer, and nothing is stored.
 */
export function aiAgentColor(id: string): string {
	return projectColor(hueFromString(id));
}

/** An agent's provider icon, in the agent's color, and name. */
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
				className="inline-flex shrink-0"
				style={{ color: aiAgentColor(agent.id) }}
			>
				<AgentTypeIcon type={agent.product} className="size-3.5" />
			</span>
			<span className="truncate">{aiAgentDisplayName(agent)}</span>
		</span>
	);
}
