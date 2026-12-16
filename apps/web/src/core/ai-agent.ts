import { z } from "zod";

/**
 * The AI coding tools whose sessions are captured: a session's product
 * (docs/data-model.md: a product is an attribute, not a record). Separate from
 * V1's registered-agent `agentTypes`, which stay Claude Code only.
 */
export const agentSessionProducts = ["claude_code", "codex"] as const;
export const agentSessionProductSchema = z.enum(agentSessionProducts);
export type AgentSessionProduct = z.infer<typeof agentSessionProductSchema>;

/**
 * The AI provider account facts an agent reports, stored on each session as
 * reported (the plan is kept per session). They never decide the session's
 * user (docs/security.md §1); they only tell which of the user's agents ran.
 */
export interface AgentProviderAccountFacts {
	provider?: string;
	accountId?: string;
	accountUuid?: string;
	organizationId?: string;
	plan?: string;
	/** Codex's `auth_mode` (e.g. ChatGPT sign-in or API key). */
	authMode?: string;
}

/**
 * V2 agents (docs/data-model.md, Domain: Agent activity): what a user has
 * work done through, registered automatically from the AI provider account a
 * session reports, one per (user, product, account). Separate from V1's
 * registered agents (`agentSchema`), which stay read-only until #346.
 *
 * The account is one of three kinds:
 * - `seat`: a subscription seat, told apart by its account id;
 * - `api_key`: API-key use (Bedrock and Vertex included), one per user and
 *   product however many keys are used;
 * - `unknown`: the user's unknown agent for the product, which takes
 *   activity whose account is not known (including the sessions carried over
 *   from V1).
 */
export const aiAgentKinds = ["seat", "api_key", "unknown"] as const;
export type AiAgentKind = (typeof aiAgentKinds)[number];

/** The stored account key of an unknown agent and of an API-key agent. */
export const UNKNOWN_AGENT_KEY = "unknown";
export const API_KEY_AGENT_KEY = "api_key";
const SEAT_KEY_PREFIX = "seat:";

/**
 * The account key of the agent a session ran as, from the account facts it
 * reports (null: none reported). The plan is never part of the key, so a seat
 * that changes plan stays one agent. Mirrored in SQL by migration
 * `0026_add_ai_agents`, which registers agents for the sessions stored before.
 *
 * - Claude Code: a seat by `user.account_uuid` (OTel) or the transcript's
 *   `accountUuid` (re-read); any other account fact without it (the plan
 *   aside) means API-key use (Bedrock and Vertex report a non-first-party
 *   provider).
 * - Codex: API-key use by its `auth_mode`; otherwise a seat by the account id
 *   (OTel's `user.account_id`, the session file's `creator_account_id`).
 *   Logins sharing a ChatGPT workspace share its account id, so they are one
 *   agent.
 */
export function aiAgentAccountKey(
	product: AgentSessionProduct,
	facts: AgentProviderAccountFacts | null,
): string {
	if (!facts) return UNKNOWN_AGENT_KEY;
	if (product === "claude_code") {
		if (facts.accountUuid) return SEAT_KEY_PREFIX + facts.accountUuid;
		const { plan: _plan, ...account } = facts;
		return Object.keys(account).length > 0
			? API_KEY_AGENT_KEY
			: UNKNOWN_AGENT_KEY;
	}
	if (facts.authMode && /api/i.test(facts.authMode)) return API_KEY_AGENT_KEY;
	return facts.accountId
		? SEAT_KEY_PREFIX + facts.accountId
		: UNKNOWN_AGENT_KEY;
}

/** An account key's kind and, for a seat, its account id. */
export function aiAgentAccount(key: string): {
	kind: AiAgentKind;
	accountId: string | null;
} {
	if (key.startsWith(SEAT_KEY_PREFIX)) {
		return { kind: "seat", accountId: key.slice(SEAT_KEY_PREFIX.length) };
	}
	return {
		kind: key === API_KEY_AGENT_KEY ? "api_key" : "unknown",
		accountId: null,
	};
}

/** The longest name a user can give an agent. */
export const MAX_AI_AGENT_NAME_LENGTH = 50;

/**
 * An agent as everyone who can see its activity sees it: its name and product.
 * `name` is the name its user gave it, or null when it has none: its name is
 * then built for display from the product, the kind, and `ordinal` — the
 * agent's place among its user's seats of the same product when there are
 * several, else null. Nothing about the account is included.
 */
export const aiAgentSummarySchema = z.object({
	id: z.string(),
	product: agentSessionProductSchema,
	kind: z.enum(aiAgentKinds),
	name: z.string().nullable(),
	ordinal: z.number().int().min(1).nullable(),
});
export type AiAgentSummary = z.infer<typeof aiAgentSummarySchema>;

/** Each product's name, the same in every locale. */
export const agentSessionProductNames: Record<AgentSessionProduct, string> = {
	claude_code: "Claude Code",
	codex: "Codex",
};

/**
 * An agent's name: the one its user gave it, or else one built from the
 * product and the kind, the same in every locale — "Claude Code" for a seat
 * ("Claude Code 2" for a later seat of the same product), "Claude Code - API"
 * for API-key use, and "Claude Code - Unknown" for the unknown agent.
 */
export function aiAgentDisplayName(agent: AiAgentSummary): string {
	if (agent.name) return agent.name;
	const product = agentSessionProductNames[agent.product];
	if (agent.kind === "api_key") return `${product} - API`;
	if (agent.kind === "unknown") return `${product} - Unknown`;
	return agent.ordinal && agent.ordinal > 1
		? `${product} ${agent.ordinal}`
		: product;
}

/**
 * One of the caller's own agents, with the account's details only its user
 * sees: the seat's account id and the plan and organization its latest session
 * reported (the plan is kept per session, so it may change).
 */
export const aiAgentSchema = aiAgentSummarySchema.extend({
	accountId: z.string().nullable(),
	plan: z.string().nullable(),
	organizationId: z.string().nullable(),
	createdAt: z.string(),
});
export type AiAgent = z.infer<typeof aiAgentSchema>;

/** Renames an agent; null (or an empty name) removes the name its user gave it. */
export const updateAiAgentInputSchema = z.strictObject({
	name: z
		.string()
		.trim()
		.max(MAX_AI_AGENT_NAME_LENGTH)
		.nullable()
		.transform((name) => name || null),
});
export type UpdateAiAgentInput = z.input<typeof updateAiAgentInputSchema>;
