import { createMemoryHistory } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { queryClient } from "@/lib/query";
import { App, createAppRouter } from "./app";

const DESCRIPTION = "Allow this device to sign in to Spantail as you.";

vi.mock("@/lib/auth-client", () => ({
	authClient: {
		getSession: vi.fn(async () => ({
			data: { session: { id: "s" }, user: { id: "me", name: "me" } },
		})),
	},
}));

let requestFound: boolean;

beforeEach(() => {
	requestFound = true;
	vi.stubGlobal(
		"fetch",
		vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init);
			const path = new URL(request.url).pathname.replace("/api/v2", "");
			if (request.method === "POST") return new Response(null, { status: 204 });
			if (path === "/me") {
				return Response.json({
					user: { id: "me", name: "me", isAdmin: false, timezone: "UTC" },
					memberships: [],
				});
			}
			if (path.startsWith("/connect/requests/")) {
				return requestFound
					? Response.json({
							userCode: "BCDF-GHJK",
							machineName: "ada-mac",
							expiresAt: "2026-06-12T00:10:00.000Z",
						})
					: Response.json(
							{ error: { code: "not_found", message: "x" } },
							{ status: 404 },
						);
			}
			return Response.json([]);
		}),
	);
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	queryClient.clear();
});

function open() {
	const router = createAppRouter({
		history: createMemoryHistory({
			initialEntries: ["/connect?code=BCDF-GHJK"],
		}),
	});
	render(<App router={router} />);
}

it.each([
	[
		"Allow",
		"You allowed the device to sign in. You can return to the terminal.",
	],
	["Deny", /^You denied/],
])("shows only the result after %s", async (action, result) => {
	open();
	const button = await screen.findByRole("button", { name: action });
	expect(screen.getByText(DESCRIPTION)).toBeDefined();
	fireEvent.click(button);
	expect(await screen.findByText(result)).toBeDefined();
	expect(screen.queryByText(DESCRIPTION)).toBeNull();
});

it("shows only that the request was not found", async () => {
	requestFound = false;
	open();
	expect(await screen.findByText(/expired/)).toBeDefined();
	expect(screen.queryByText(DESCRIPTION)).toBeNull();
});
