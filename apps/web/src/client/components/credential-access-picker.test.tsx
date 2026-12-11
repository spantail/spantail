import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import {
	type AccessDraft,
	CredentialAccessPicker,
} from "./credential-access-picker";

vi.mock("@/lib/api", () => ({
	api: {
		getAccessOptions: async () => [
			{ id: "w1", name: "Whole", projects: [{ id: "p1", name: "P1" }] },
			{
				id: "w2",
				name: "Partial",
				projects: [
					{ id: "p2", name: "P2" },
					{ id: "p3", name: "P3" },
				],
			},
			{ id: "w3", name: "None", projects: [{ id: "p4", name: "P4" }] },
		],
	},
}));

afterEach(cleanup);

it("marks a workspace with only some projects selected as partial", async () => {
	const value: AccessDraft = {
		mode: "selected",
		workspaces: [
			{ workspaceId: "w1", projectIds: null },
			{ workspaceId: "w2", projectIds: ["p2"] },
		],
	};
	render(
		<QueryClientProvider client={new QueryClient()}>
			<CredentialAccessPicker value={value} onChange={() => {}} admin={false} />
		</QueryClientProvider>,
	);
	await screen.findByText("Partial");
	const state = (id: string) =>
		document.getElementById(`access-ws-${id}`)?.getAttribute("data-state");
	expect(state("w1")).toBe("checked");
	expect(state("w2")).toBe("indeterminate");
	expect(state("w3")).toBe("unchecked");
});
