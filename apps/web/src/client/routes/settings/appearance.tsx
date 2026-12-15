import { createFileRoute, redirect } from "@tanstack/react-router";

// The workspace colour lives in General; keep stale bookmarks working.
export const Route = createFileRoute("/settings/appearance")({
	beforeLoad: () => {
		throw redirect({ to: "/settings/general" });
	},
});
