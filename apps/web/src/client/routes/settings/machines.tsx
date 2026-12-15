import { createFileRoute, redirect } from "@tanstack/react-router";

// Signed-in devices became Devices & apps; keep stale bookmarks working.
export const Route = createFileRoute("/settings/machines")({
	beforeLoad: () => {
		throw redirect({ to: "/settings/devices" });
	},
});
