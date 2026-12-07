import type { AiAgentSummary } from "@spantail/core";
import { useTranslation } from "react-i18next";

import { hueFromString, projectColor } from "@/lib/hue";
import { cn } from "@/lib/utils";

type Translate = ReturnType<typeof useTranslation>["t"];

/**
 * An agent's name: the one its user gave it, or else one built from the
 * product and the kind, the same in every locale — "Claude Code" for a seat
 * ("Claude Code 2" for a later seat of the same product), "Claude Code - API"
 * for API-key use, and "Claude Code - Unknown" for the unknown-account agent.
 * Nothing about the account (its id or plan) is shown, since others see this
 * name too.
 */
export function aiAgentName(t: Translate, agent: AiAgentSummary): string {
	if (agent.name) return agent.name;
	const product = t(`agentSessions.agents.${agent.product}`);
	if (agent.kind === "api_key") return t("aiAgents.name.apiKey", { product });
	if (agent.kind === "unknown") return t("aiAgents.name.unknown", { product });
	return agent.ordinal && agent.ordinal > 1
		? t("aiAgents.name.numbered", { product, ordinal: agent.ordinal })
		: product;
}

/**
 * An agent's color, picked from its id with the hue hash templates use, so it
 * is the same on every screen and for every viewer, and nothing is stored.
 */
function aiAgentColor(id: string): string {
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
	const { t } = useTranslation();
	return (
		<span className={cn("inline-flex min-w-0 items-center gap-1.5", className)}>
			<span
				aria-hidden
				className="size-2 shrink-0 rounded-full"
				style={{ backgroundColor: aiAgentColor(agent.id) }}
			/>
			<span className="truncate">{aiAgentName(t, agent)}</span>
		</span>
	);
}
