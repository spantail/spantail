import { queryOptions } from "@tanstack/react-query";
import { redirect } from "@tanstack/react-router";

import { api } from "@/lib/api";
import { queryClient } from "@/lib/query";

/**
 * What the signed-out pages read about the instance: the sign-in methods that
 * work now, email delivery, and whether it has no users yet. A key of its own,
 * so these fields never stand in for the signed-in response, which carries
 * more.
 */
export const publicInstanceQuery = queryOptions({
	queryKey: ["instance", "public"],
	queryFn: () => api.getInstance(),
});

/** Sends the password pages to the sign-in page while passwords are off. */
export async function requirePasswordSignIn(): Promise<void> {
	// When the instance can't be read the page opens; the server still refuses.
	const instance = await queryClient
		.fetchQuery(publicInstanceQuery)
		.catch(() => null);
	if (instance?.passwordEnabled === false) throw redirect({ to: "/login" });
}
