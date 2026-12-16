import { createFileRoute, redirect } from "@tanstack/react-router";

// Preferences became Profile; keep stale bookmarks working.
export const Route = createFileRoute("/settings/preferences")({
	beforeLoad: () => {
		throw redirect({ to: "/settings/profile" });
	},
});
