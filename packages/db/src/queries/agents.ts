import { eq } from "drizzle-orm";

import type { Database } from "../index";
import type { agentEntries, agentEvents } from "../schema/agents";
import { agents } from "../schema/agents";

// main's V1 registered agents and their sessions. Nothing reads them any more
// but the V1-to-V2 migration checks; the tables are dropped in #346.

export type AgentRow = typeof agents.$inferSelect;
export type AgentEntryRow = typeof agentEntries.$inferSelect;
export type AgentEventRow = typeof agentEvents.$inferSelect;

export async function getAgentById(
	db: Database,
	id: string,
): Promise<AgentRow | undefined> {
	return db.select().from(agents).where(eq(agents.id, id)).get();
}
