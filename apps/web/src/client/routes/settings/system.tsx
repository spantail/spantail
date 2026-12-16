import { createFileRoute, redirect } from "@tanstack/react-router";

// System became About Spantail; keep stale bookmarks working.
export const Route = createFileRoute("/settings/system")({
	beforeLoad: () => {
		throw redirect({ to: "/settings/about" });
	},
});
