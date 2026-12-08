import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api";

/** The signed-in user's own agents. */
export function useAiAgents() {
	return useQuery({
		queryKey: ["ai-agents"],
		queryFn: () => api.listAiAgents(),
	});
}
