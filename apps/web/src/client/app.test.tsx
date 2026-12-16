import { createMemoryHistory } from "@tanstack/react-router";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { queryClient } from "@/lib/query";
import { App, createAppRouter } from "./app";

const NOW = "2026-06-12T00:00:00.000Z";

const sessionPayload = {
	session: {
		id: "s1",
		token: "tok",
		userId: "u1",
		expiresAt: "2027-01-01T00:00:00.000Z",
	},
	user: {
		id: "u1",
		name: "Kato",
		email: "kato@example.com",
		emailVerified: false,
		isAdmin: true,
		createdAt: NOW,
		updatedAt: NOW,
	},
};

const mePayload = {
	user: { id: "u1", name: "Kato", email: "kato@example.com", isAdmin: true },
	memberships: [
		{
			id: "ws1",
			slug: "acme",
			name: "Acme",
			timezone: "Asia/Tokyo",
			accentColor: "neutral",
			settings: {},
			createdAt: NOW,
			archivedAt: null,
			role: "owner",
		},
	],
};

// The Better Auth client performs real HTTP through its own fetch wrapper;
// mock it at the module boundary. The API client late-binds globalThis.fetch,
// so the fetch stub below covers /api/v2/*.
const getSession = vi.fn();
vi.mock("@/lib/auth-client", () => ({
	authClient: {
		getSession: () => getSession(),
		signOut: vi.fn(),
		signIn: { email: vi.fn() },
		signUp: { email: vi.fn() },
	},
}));

function json(body: unknown): Response {
	return new Response(JSON.stringify(body), {
		headers: { "content-type": "application/json" },
	});
}

const zeroStats = { groups: [] };

const projectPayload = {
	slug: "website",
	name: "Website",
	description: null,
	status: "active",
	createdAt: NOW,
	archivedAt: null,
};

beforeEach(() => {
	vi.stubGlobal(
		"fetch",
		vi.fn(async (input: RequestInfo | URL) => {
			const url = new URL(String(input instanceof Request ? input.url : input));
			switch (url.pathname) {
				case "/api/v2/me":
					return json(mePayload);
				case "/api/v2/instance":
					return json({
						version: "v0.0.0-test",
						emailEnabled: false,
						authProviders: { google: false, github: false },
						passwordEnabled: true,
						selfSignupAvailable: false,
					});
				case "/api/v2/work-entries/summary":
					return json(zeroStats);
				case "/api/v2/agent-sessions/summary":
					return json({ groups: [], agents: [] });
				case "/api/v2/workspaces/ws1/projects":
					return json([{ ...projectPayload, id: "p1", workspaceId: "ws1" }]);
				default:
					return json([]);
			}
		}),
	);
	// happy-dom has no IntersectionObserver; the timeline sentinel needs one.
	vi.stubGlobal(
		"IntersectionObserver",
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
	);
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	// The query cache is a module singleton, so reset it between tests to stop
	// one test's `me`/workspace data from leaking into the next.
	queryClient.clear();
	// The workspace provider persists the active workspace here; clear it so
	// each test starts from a known (empty) selection.
	localStorage.clear();
});

async function renderApp(initialPath: string) {
	const router = createAppRouter({
		history: createMemoryHistory({ initialEntries: [initialPath] }),
	});
	render(<App router={router} />);
	return router;
}

it("redirects anonymous visitors to the login screen", async () => {
	getSession.mockResolvedValue({ data: null });
	const router = await renderApp("/");

	expect(await screen.findByRole("button", { name: "Sign in" })).toBeDefined();
	expect(await screen.findByLabelText("Email")).toBeDefined();
	expect(router.state.location.pathname).toBe("/login");
});

it("opens the log-work dialog with the c shortcut", async () => {
	getSession.mockResolvedValue({ data: sessionPayload });
	await renderApp("/");
	await screen.findAllByText("Acme");

	// Modified keypresses are left alone (e.g. browser shortcuts).
	fireEvent.keyDown(window, { key: "c", metaKey: true });
	expect(screen.queryByRole("dialog")).toBeNull();

	fireEvent.keyDown(window, { key: "c" });
	const dialog = await screen.findByRole("dialog");
	expect(
		within(dialog).getByRole("heading", { name: "Log work" }),
	).toBeDefined();

	// A second press while the dialog is open must not stack another one.
	fireEvent.keyDown(window, { key: "c" });
	expect(screen.getAllByRole("dialog")).toHaveLength(1);
});

it("renders the authed shell with sidebar for a session", async () => {
	getSession.mockResolvedValue({ data: sessionPayload });
	await renderApp("/");

	// The workspace switcher shows the membership; the nav renders
	// tooltip-enabled sidebar buttons, so this catches missing providers.
	// "Reports" only exists in the header's user-scoped zone.
	expect((await screen.findAllByText("Acme")).length).toBeGreaterThan(0);
	expect((await screen.findAllByText("Reports")).length).toBeGreaterThan(0);
	expect((await screen.findAllByText("Projects")).length).toBeGreaterThan(0);
	expect(await screen.findByRole("button", { name: "Log work" })).toBeDefined();
});

it("redirects the removed entries route to home", async () => {
	getSession.mockResolvedValue({ data: sessionPayload });
	const router = await renderApp("/entries");

	// `/entries` → `/` → the active workspace dashboard.
	expect(await screen.findByText("Daily")).toBeDefined();
	expect(router.state.location.pathname).toBe("/w/acme");
});

it("redirects the bare home route to the active workspace dashboard", async () => {
	getSession.mockResolvedValue({ data: sessionPayload });
	const router = await renderApp("/");

	expect(await screen.findByText("Daily")).toBeDefined();
	expect(router.state.location.pathname).toBe("/w/acme");
});

it("redirects an admin with no workspace to the setup wizard", async () => {
	getSession.mockResolvedValue({ data: sessionPayload });
	// A freshly bootstrapped instance: the first user is an admin but has no
	// membership yet, so the home hub should hand them to the onboarding wizard.
	const adminNoWorkspace = { ...mePayload, memberships: [] };
	vi.stubGlobal(
		"fetch",
		vi.fn(async (input: RequestInfo | URL) => {
			const url = new URL(String(input instanceof Request ? input.url : input));
			switch (url.pathname) {
				case "/api/v2/me":
					return json(adminNoWorkspace);
				default:
					return json([]);
			}
		}),
	);

	const router = await renderApp("/");

	expect(await screen.findByText("Create your first workspace")).toBeDefined();
	expect(router.state.location.pathname).toBe("/setup");
});

it("renders a project page addressed by its slug", async () => {
	getSession.mockResolvedValue({ data: sessionPayload });
	const router = await renderApp("/w/acme/projects/website");

	expect((await screen.findAllByText("Website")).length).toBeGreaterThan(0);
	expect(router.state.location.pathname).toBe("/w/acme/projects/website");
});

it("pre-selects the project when logging work from a project page", async () => {
	getSession.mockResolvedValue({ data: sessionPayload });
	await renderApp("/w/acme/projects/website");
	// Wait for the projects query so the contextual default can resolve.
	await screen.findAllByText("Website");

	fireEvent.keyDown(window, { key: "c" });
	const dialog = await screen.findByRole("dialog");
	// Matches the select's rendered value (and its hidden native option).
	expect(
		(await within(dialog).findAllByText("Website")).length,
	).toBeGreaterThan(0);
});

it("shows a not-found message for an unknown project slug", async () => {
	getSession.mockResolvedValue({ data: sessionPayload });
	await renderApp("/w/acme/projects/ghost");

	expect(
		await screen.findByText("Project not found in this workspace."),
	).toBeDefined();
});

it("redirects an unknown workspace slug to the active workspace", async () => {
	getSession.mockResolvedValue({ data: sessionPayload });
	const router = await renderApp("/w/ghost");

	expect(await screen.findByText("Daily")).toBeDefined();
	expect(router.state.location.pathname).toBe("/w/acme");
});

it("renders the home dashboard and the empty timeline for the period", async () => {
	getSession.mockResolvedValue({ data: sessionPayload });
	await renderApp("/");

	expect(await screen.findByText("Daily")).toBeDefined();
	expect(await screen.findByText("By project")).toBeDefined();
	expect(await screen.findByText("No entries in this period.")).toBeDefined();
});

it("keeps the URL-selected workspace active after leaving the scoped route", async () => {
	getSession.mockResolvedValue({ data: sessionPayload });
	// Last-visited is Acme (the first membership), but the user deep-links into
	// Beta — the URL must win even after navigating to a top-level surface.
	localStorage.setItem("spantail.ws", "ws1");
	const twoWorkspaceMe = {
		...mePayload,
		memberships: [
			mePayload.memberships[0],
			{
				id: "ws2",
				slug: "beta",
				name: "Beta",
				timezone: "Asia/Tokyo",
				accentColor: "neutral",
				settings: {},
				createdAt: NOW,
				archivedAt: null,
				role: "owner",
			},
		],
	};
	vi.stubGlobal(
		"fetch",
		vi.fn(async (input: RequestInfo | URL) => {
			const url = new URL(String(input instanceof Request ? input.url : input));
			switch (url.pathname) {
				case "/api/v2/me":
					return json(twoWorkspaceMe);
				case "/api/v2/work-entries/summary":
					return json(zeroStats);
				case "/api/v2/agent-sessions/summary":
					return json({ groups: [], agents: [] });
				default:
					return json([]);
			}
		}),
	);

	const router = await renderApp("/w/beta");
	await screen.findByText("Daily");
	expect(router.state.location.pathname).toBe("/w/beta");

	// Going back to the home hub must forward to Beta, not the stale first
	// workspace, proving the URL selection was folded into state.
	router.navigate({ to: "/" });
	await waitFor(() => expect(router.state.location.pathname).toBe("/w/beta"));
});

it("renders the settings takeover with the rail and workspaces column", async () => {
	getSession.mockResolvedValue({ data: sessionPayload });
	const router = await renderApp("/settings/general");

	// The rail replaces the workspace nav: it carries a Close link back to the
	// workspace, and the workspaces column marks the edited workspace.
	expect(await screen.findByRole("link", { name: "Close" })).toBeDefined();
	const row = await screen.findByRole("button", { name: /Acme/ });
	expect(row.getAttribute("aria-current")).toBe("true");
	// The page edits the selected workspace (the sole membership).
	expect(await screen.findByDisplayValue("Acme")).toBeDefined();
	expect(router.state.location.pathname).toBe("/settings/general");
});

it("redirects the bare settings path to the profile page", async () => {
	getSession.mockResolvedValue({ data: sessionPayload });
	// The sidebar cog links to /settings (no trailing slash); it must land on
	// the first page, not a blank pane.
	const router = await renderApp("/settings");

	await waitFor(() =>
		expect(router.state.location.pathname).toBe("/settings/profile"),
	);
	expect((await screen.findAllByText("Profile")).length).toBeGreaterThan(0);
});

it("redirects a moved settings path to its new page", async () => {
	getSession.mockResolvedValue({ data: sessionPayload });
	const router = await renderApp("/settings/machines");

	await waitFor(() =>
		expect(router.state.location.pathname).toBe("/settings/devices"),
	);
	expect((await screen.findAllByText("Devices & apps")).length).toBeGreaterThan(
		0,
	);
});

it("hides admin-only settings sections from non-admins", async () => {
	getSession.mockResolvedValue({ data: sessionPayload });
	const nonAdminMe = {
		...mePayload,
		user: { ...mePayload.user, isAdmin: false },
	};
	vi.stubGlobal(
		"fetch",
		vi.fn(async (input: RequestInfo | URL) => {
			const url = new URL(String(input instanceof Request ? input.url : input));
			switch (url.pathname) {
				case "/api/v2/me":
					return json(nonAdminMe);
				default:
					return json([]);
			}
		}),
	);

	await renderApp("/settings/about");

	// About is everyone's; the Instance group is instance admins' only.
	expect((await screen.findAllByText("About Spantail")).length).toBeGreaterThan(
		0,
	);
	expect(screen.queryByText("Users")).toBeNull();
	expect(screen.queryByText("Email & sign-in")).toBeNull();
	// Templates need the template-author capability.
	expect(screen.queryByText("Report templates")).toBeNull();
	// Agents are the user's own, so the page is everyone's.
	expect(screen.getByText("Agents")).toBeTruthy();
});

it("keeps the settings workspace selection across sections", async () => {
	getSession.mockResolvedValue({ data: sessionPayload });
	const twoWorkspaceMe = {
		...mePayload,
		memberships: [
			mePayload.memberships[0],
			{
				id: "ws2",
				slug: "beta",
				name: "Beta",
				timezone: "Asia/Tokyo",
				accentColor: "neutral",
				settings: {},
				createdAt: NOW,
				archivedAt: null,
				role: "owner",
			},
		],
	};
	vi.stubGlobal(
		"fetch",
		vi.fn(async (input: RequestInfo | URL) => {
			const url = new URL(String(input instanceof Request ? input.url : input));
			switch (url.pathname) {
				case "/api/v2/me":
					return json(twoWorkspaceMe);
				default:
					return json([]);
			}
		}),
	);

	const router = await renderApp("/settings/general");
	expect(await screen.findByDisplayValue("Acme")).toBeDefined();

	// One click in the workspaces column shows the same page for the other
	// workspace; the app's own open workspace stays as it is.
	fireEvent.click(await screen.findByRole("button", { name: /Beta/ }));
	expect(await screen.findByDisplayValue("Beta")).toBeDefined();
	expect(router.state.location.pathname).toBe("/settings/general");
	expect(localStorage.getItem("spantail.ws")).toBe("ws1");

	// The selection is held by the settings shell, so it survives switching
	// pages (it is not part of the route).
	router.navigate({ to: "/settings/members" });
	await waitFor(() =>
		expect(router.state.location.pathname).toBe("/settings/members"),
	);
	router.navigate({ to: "/settings/general" });
	expect(await screen.findByDisplayValue("Beta")).toBeDefined();

	// The column belongs to the Workspace pages only.
	router.navigate({ to: "/settings/profile" });
	await waitFor(() =>
		expect(screen.queryByRole("button", { name: /Beta/ })).toBeNull(),
	);
});

it.each([
	{
		state: "added, even after the App is gone",
		isAdmin: false,
		appOn: false,
		linked: true,
		text: "@octocat",
		action: "Remove",
	},
	{
		state: "no App, not an instance admin",
		isAdmin: false,
		appOn: false,
		linked: false,
		text: /Ask an instance admin/,
		action: null,
	},
	{
		state: "no App, instance admin",
		isAdmin: true,
		appOn: false,
		linked: false,
		text: /Register the GitHub App first/,
		action: "Go to GitHub App",
	},
	{
		state: "not added",
		isAdmin: false,
		appOn: true,
		linked: false,
		text: "No GitHub account added",
		action: "Add on GitHub",
	},
])(
	"shows one next step on the GitHub account page: $state",
	async ({ isAdmin, appOn, linked, text, action }) => {
		getSession.mockResolvedValue({ data: sessionPayload });
		vi.stubGlobal(
			"fetch",
			vi.fn(async (input: RequestInfo | URL) => {
				const url = new URL(
					String(input instanceof Request ? input.url : input),
				);
				switch (url.pathname) {
					case "/api/v2/me":
						return json({ ...mePayload, user: { ...mePayload.user, isAdmin } });
					case "/api/v2/instance":
						return json({ githubAppEnabled: appOn });
					case "/api/v2/me/github":
						return json(
							linked
								? { linked: true, login: "octocat", linkedAt: NOW }
								: { linked: false },
						);
					default:
						return json([]);
				}
			}),
		);

		await renderApp("/settings/github-account");

		expect(await screen.findByText(text)).toBeDefined();
		expect(screen.getByText(/Not used for signing in/)).toBeDefined();
		// The setup steps head only the GitHub App and GitHub repositories pages.
		expect(
			screen.queryByRole("navigation", { name: "GitHub setup" }),
		).toBeNull();
		const actions = ["Remove", "Go to GitHub App", "Add on GitHub"].filter(
			(name) =>
				screen.queryByRole("button", { name }) ??
				screen.queryByRole("link", { name }),
		);
		expect(actions).toEqual(action ? [action] : []);
	},
);
