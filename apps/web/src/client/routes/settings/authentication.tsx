import { createFileRoute, redirect } from "@tanstack/react-router";

// Authentication became Sign-in; keep stale bookmarks working.
export const Route = createFileRoute("/settings/authentication")({
	beforeLoad: () => {
		throw redirect({ to: "/settings/sign-in" });
	},
});
