import { createFileRoute, redirect } from "@tanstack/react-router";

// GitHub became GitHub App; keep stale bookmarks working.
export const Route = createFileRoute("/settings/github")({
	beforeLoad: () => {
		throw redirect({ to: "/settings/github-app" });
	},
});
