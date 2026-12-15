import { createFileRoute, redirect } from "@tanstack/react-router";

// Features became Email & sign-in; keep stale bookmarks working.
export const Route = createFileRoute("/settings/features")({
	beforeLoad: () => {
		throw redirect({ to: "/settings/email-sign-in" });
	},
});
