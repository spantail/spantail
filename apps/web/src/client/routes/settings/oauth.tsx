import { createFileRoute, redirect } from "@tanstack/react-router";

// Social login settings moved into Email & sign-in; keep stale bookmarks working.
export const Route = createFileRoute("/settings/oauth")({
	beforeLoad: () => {
		throw redirect({ to: "/settings/email-sign-in" });
	},
});
