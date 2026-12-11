import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { CredentialAccessDialog } from "./credential-access-dialog";

vi.mock("@/lib/api", () => ({
	api: {
		getAccessOptions: async () => [
			{ id: "w1", name: "Northwind", projects: [] },
			{ id: "w2", name: "Meridian", projects: [] },
		],
	},
}));

afterEach(cleanup);

// No i18n instance is initialised in client tests, so labels are their keys.
it("reopens Configure on the saved access, not a canceled edit", async () => {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<CredentialAccessDialog
				name="Laptop"
				access={{
					mode: "selected",
					workspaces: [
						{ workspaceId: "w1", name: "Northwind", projects: null },
					],
					reachesNothing: false,
				}}
				admin={false}
				queryKey="credentials"
				save={async () => {}}
			/>
		</QueryClientProvider>,
	);
	const meridian = async () =>
		(await screen.findByRole("checkbox", { name: "Meridian" })).getAttribute(
			"data-state",
		);

	fireEvent.click(screen.getByText("credentialAccess.configureAction"));
	fireEvent.click(await screen.findByRole("checkbox", { name: "Meridian" }));
	expect(await meridian()).toBe("checked");
	fireEvent.click(screen.getByText("credentialAccess.cancel"));

	fireEvent.click(screen.getByText("credentialAccess.configureAction"));
	expect(await meridian()).toBe("unchecked");
});
