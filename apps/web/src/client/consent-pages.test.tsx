import { createMemoryHistory } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { queryClient } from "@/lib/query";
import { App, createAppRouter } from "./app";

const DEVICE_DESCRIPTION = "Allow this device to sign in to Spantail as you.";
const APP_DESCRIPTION =
	"An app asks to use Spantail as you. It can do only what you allow here, and never more than you can do yourself.";

const auth = vi.hoisted(() => ({ device: vi.fn(), publicClient: vi.fn() }));
vi.mock("@/lib/auth-client", () => ({
	authClient: {
		getSession: vi.fn(async () => ({
			data: { session: { id: "s" }, user: { id: "me", name: "me" } },
		})),
		device: Object.assign(auth.device, {
			deny: vi.fn(async () => ({ error: null })),
		}),
		oauth2: { publicClient: auth.publicClient },
		$fetch: vi.fn(async () => ({ error: null })),
	},
}));

let requestFound: boolean;

beforeEach(() => {
	requestFound = true;
	auth.device.mockResolvedValue({
		data: { client_id: "export", scope: "read", status: "pending" },
		error: null,
	});
	auth.publicClient.mockResolvedValue({
		data: { client_name: "Month-end export" },
		error: null,
	});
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

function open(path: string) {
	const router = createAppRouter({
		history: createMemoryHistory({ initialEntries: [path] }),
	});
	render(<App router={router} />);
}

const CONNECT = "/connect?code=BCDF-GHJK";
const DEVICE = "/device?user_code=BCDFGHJK";

it.each([
	[CONNECT, "Allow", DEVICE_DESCRIPTION, /^You allowed the device/],
	[CONNECT, "Deny", DEVICE_DESCRIPTION, /^You denied the sign-in/],
	[DEVICE, "Allow", APP_DESCRIPTION, /^You allowed the app/],
	[DEVICE, "Deny", APP_DESCRIPTION, /^You denied the app/],
])(
	"%s shows only the result after %s",
	async (path, action, description, result) => {
		open(path);
		const button = await screen.findByRole("button", { name: action });
		expect(screen.getByText(description)).toBeDefined();
		fireEvent.click(button);
		expect(await screen.findByText(result)).toBeDefined();
		expect(screen.queryByText(description)).toBeNull();
	},
);

it.each([
	[CONNECT, DEVICE_DESCRIPTION, /^This request was not found/],
	[DEVICE, APP_DESCRIPTION, /^This code is not valid/],
	["/consent", APP_DESCRIPTION, /^This request is not valid/],
])(
	"%s shows only the error for an unknown request",
	async (path, description, error) => {
		requestFound = false;
		auth.device.mockResolvedValue({
			data: null,
			error: { error_description: "x" },
		});
		open(path);
		expect(await screen.findByText(error)).toBeDefined();
		expect(screen.queryByText(description)).toBeNull();
	},
);
