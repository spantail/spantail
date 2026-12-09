import type { AgentSessionTokenTotals, TokensByAgent } from "@spantail/core";

/**
 * Tokens added up across agents, for the screens that show a trend or an
 * item's total (a project's per-member chart, the GitHub tab's column). The
 * API never adds them up — products and contracts differ — so the screen does,
 * where the owner chose to. Null when no agent's tokens are known.
 */
export function tokensAcrossAgents(
	list: TokensByAgent,
): AgentSessionTokenTotals | null {
	if (list.length === 0) return null;
	const sum: AgentSessionTokenTotals = {
		inputTokens: 0,
		outputTokens: 0,
		cacheReadTokens: 0,
		cacheCreationTokens: 0,
		totalTokens: 0,
	};
	for (const { tokens } of list) {
		sum.inputTokens += tokens.inputTokens;
		sum.outputTokens += tokens.outputTokens;
		sum.cacheReadTokens += tokens.cacheReadTokens;
		sum.cacheCreationTokens += tokens.cacheCreationTokens;
		sum.totalTokens += tokens.totalTokens;
	}
	return sum;
}
