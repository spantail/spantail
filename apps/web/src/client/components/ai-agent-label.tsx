import type { AiAgentSummary } from "@spantail/core";
import { useTranslation } from "react-i18next";

import { hueFromString, projectColor } from "@/lib/hue";
import { cn } from "@/lib/utils";

type Translate = ReturnType<typeof useTranslation>["t"];

/**
 * An agent's name: the one its user gave it, or its default name built from
 * the product and the kind — "Claude Code - Subscription", "Codex - API key",
 * or the bare product for a default agent — with the seat's place among its
 * user's seats of the product when there are several. Nothing about the
 * account (its id or plan) is shown, since others see this name too.
 */
export function aiAgentName(t: Translate, agent: AiAgentSummary): string {
	if (agent.name) return agent.name;
	const product = t(`agentSessions.agents.${agent.product}`);
	if (agent.kind === "default") return product;
	const name = t("aiAgents.defaultName", {
		product,
		kind: t(`aiAgents.kind.${agent.kind}`),
	});
	return agent.ordinal ? `${name} ${agent.ordinal}` : name;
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
