import { createFileRoute, redirect } from "@tanstack/react-router";

// Integrations became GitHub repositories; keep stale bookmarks working.
export const Route = createFileRoute("/settings/integrations")({
	beforeLoad: () => {
		throw redirect({ to: "/settings/repositories" });
	},
});
