import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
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
// The dialog is opened from a row's menu; this stands in for it.
function Opener(
	props: Omit<
		React.ComponentProps<typeof CredentialAccessDialog>,
		"open" | "onOpenChange"
	>,
) {
	const [open, setOpen] = useState(false);
	return (
		<>
			<button type="button" onClick={() => setOpen(true)}>
				open
			</button>
			<CredentialAccessDialog {...props} open={open} onOpenChange={setOpen} />
		</>
	);
}

it("reopens on the saved access, not a canceled edit", async () => {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<Opener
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

	fireEvent.click(screen.getByText("open"));
	fireEvent.click(await screen.findByRole("checkbox", { name: "Meridian" }));
	expect(await meridian()).toBe("checked");
	fireEvent.click(screen.getByText("credentialAccess.cancel"));

	fireEvent.click(screen.getByText("open"));
	expect(await meridian()).toBe("unchecked");
});

it("says activity is sent regardless only for what sends it", async () => {
	const dialog = (sendsActivity?: boolean) => (
		<QueryClientProvider client={new QueryClient()}>
			<Opener
				name="Laptop"
				access={{ mode: "all" }}
				admin={false}
				queryKey="credentials"
				sendsActivity={sendsActivity}
				save={async () => {}}
			/>
		</QueryClientProvider>
	);
	const note = () => screen.queryByText("credentialAccess.configureDeviceNote");

	render(dialog());
	fireEvent.click(screen.getByText("open"));
	expect(note()).toBeNull();
	cleanup();

	render(dialog(true));
	fireEvent.click(screen.getByText("open"));
	expect(note()).not.toBeNull();
});
