import { createFileRoute, redirect } from "@tanstack/react-router";

// Email settings moved into Email & sign-in; keep stale bookmarks working.
export const Route = createFileRoute("/settings/email")({
	beforeLoad: () => {
		throw redirect({ to: "/settings/email-sign-in" });
	},
});
