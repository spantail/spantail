import type { Instance, ManagedUser } from "@spantail/core";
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
const INVITED = "kimura@example.com";

const auth = vi.hoisted(() => ({
	getSession: vi.fn(),
	signInEmail: vi.fn(),
	signInSocial: vi.fn(),
	listAccounts: vi.fn(),
}));
vi.mock("@/lib/auth-client", () => ({
	authClient: {
		getSession: auth.getSession,
		signOut: vi.fn(),
		signIn: { email: auth.signInEmail, social: auth.signInSocial },
		signUp: { email: vi.fn() },
		listAccounts: auth.listAccounts,
	},
}));

// What the stubbed API answers; each test changes what it is about.
let google: boolean;
let github: boolean;
let passwordEnabled: boolean;
let selfSignupAvailable: boolean;
let emailEnabled: boolean;
let users: ManagedUser[];
let patches: unknown[];

function user(
	id: string,
	providers: ManagedUser["providers"],
	extra: Partial<ManagedUser> = {},
): ManagedUser {
	return {
		id,
		name: id,
		email: `${id}@example.com`,
		imageUrl: null,
		isAdmin: false,
		canManageTemplates: false,
		disabled: false,
		createdAt: NOW,
		providers,
		hasPassword: true,
		workspaces: [],
		...extra,
	};
}

beforeEach(() => {
	google = true;
	github = true;
	passwordEnabled = true;
	selfSignupAvailable = false;
	emailEnabled = true;
	users = [user("me", ["google"], { isAdmin: true })];
	patches = [];
	auth.getSession.mockResolvedValue({ data: null });
	auth.signInSocial.mockResolvedValue({});
	auth.listAccounts.mockResolvedValue({ data: [] });
	vi.stubGlobal(
		"fetch",
		vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init);
			const path = new URL(request.url).pathname.replace("/api/v2", "");
			if (request.method === "PATCH") patches.push(await request.json());
			if (path === "/users" && request.method === "POST") {
				return Response.json(user("ken", [], { hasPassword: false }));
			}
			switch (path) {
				case "/instance":
					return Response.json({
						version: "v0.0.0-test",
						emailEnabled,
						authProviders: { google, github },
						passwordEnabled,
						selfSignupAvailable,
					} satisfies Instance);
				case "/instance/settings/oauth":
					return Response.json({
						google: { enabled: google, configured: true },
						github: { enabled: github, configured: true },
						passwordEnabled,
						googleAllowedDomains: [],
					});
				case "/instance/settings/email":
					return Response.json({
						emailEnabled,
						emailFromAddress: "noreply@example.com",
						emailFromName: null,
					});
				case "/invitations/accept/tok":
					return Response.json({ email: INVITED });
				case "/me":
					return Response.json({
						user: {
							id: "me",
							name: "me",
							email: "me@x.test",
							isAdmin: true,
							timezone: "UTC",
						},
						memberships: [],
					});
				case "/users":
					return Response.json(users);
				default:
					return Response.json([]);
			}
		}),
	);
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
	queryClient.clear();
	localStorage.clear();
});

function open(path: string) {
	const router = createAppRouter({
		history: createMemoryHistory({ initialEntries: [path] }),
	});
	render(<App router={router} />);
	return router;
}

function openSignedIn(path: string) {
	auth.getSession.mockResolvedValue({
		data: {
			session: { id: "s", token: "t", userId: "me", expiresAt: NOW },
			user: { id: "me", name: "me", email: "me@x.test", isAdmin: true },
		},
	});
	return open(path);
}

const button = (name: string) => screen.queryByRole("button", { name });

it("offers the providers first, then a password", async () => {
	open("/login");
	const first = await screen.findByRole("button", {
		name: "Continue with Google",
	});
	const form = screen.getByLabelText("Password");
	expect(
		first.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING,
	).toBeTruthy();
	expect(button("Continue with GitHub")).not.toBeNull();
	expect(button("Sign in")).not.toBeNull();
	expect(screen.getByText("Forgot password?")).toBeDefined();
});

it("shows only the usable providers while password is off", async () => {
	passwordEnabled = false;
	github = false;
	open("/login");
	expect(
		await screen.findByText("Sign in with your Google account."),
	).toBeDefined();
	expect(button("Continue with Google")).not.toBeNull();
	expect(button("Continue with GitHub")).toBeNull();
	expect(button("Sign in")).toBeNull();
	expect(screen.queryByLabelText("Email")).toBeNull();
	expect(screen.queryByText("Forgot password?")).toBeNull();
});

it("says when the email or password is wrong", async () => {
	auth.signInEmail.mockResolvedValue({
		error: { code: "INVALID_EMAIL_OR_PASSWORD", message: "x" },
	});
	open("/login");
	fireEvent.change(await screen.findByLabelText("Email"), {
		target: { value: "a@example.com" },
	});
	fireEvent.change(screen.getByLabelText("Password"), {
		target: { value: "wrong-password" },
	});
	fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
	expect((await screen.findByRole("alert")).textContent).toBe(
		"The email or password is wrong.",
	);
});

it("says when the chosen account can't be used, but not when cancelled", async () => {
	open("/login?error=SIGN_IN_NOT_ALLOWED");
	expect((await screen.findByRole("alert")).textContent).toContain(
		"This account can't use this Spantail.",
	);
	cleanup();
	open("/login?error=access_denied");
	await screen.findByRole("button", { name: "Continue with Google" });
	expect(screen.queryByRole("alert")).toBeNull();
});

it("asks for the first admin only while there are no users", async () => {
	google = false;
	github = false;
	selfSignupAvailable = true;
	open("/login");
	expect(
		await screen.findByRole("heading", { name: "Create the first admin" }),
	).toBeDefined();
	expect(screen.getByLabelText("Name")).toBeDefined();
	expect(button("Create account")).not.toBeNull();
	expect(button("Sign in")).toBeNull();
});

it.each([
	["/forgot-password", "Send reset link"],
	["/reset-password/tok", "Reset password"],
])("opens %s only while password is on", async (path, action) => {
	open(path);
	expect(await screen.findByRole("button", { name: action })).toBeDefined();
	cleanup();
	queryClient.clear();

	passwordEnabled = false;
	const router = open(path);
	expect(
		await screen.findByRole("button", { name: "Continue with Google" }),
	).toBeDefined();
	expect(router.state.location.pathname).toBe("/login");
});

it("lets an invitee join with a provider or a password", async () => {
	open("/invite/tok");
	fireEvent.click(
		await screen.findByRole("button", { name: "Join with GitHub" }),
	);
	expect(auth.signInSocial).toHaveBeenCalledWith({
		provider: "github",
		callbackURL: "/",
		errorCallbackURL: "/invite/tok",
	});
	expect(button("Join with Google")).not.toBeNull();
	expect(button("Join")).not.toBeNull();
	expect(screen.getByLabelText("Name")).toBeDefined();
});

it("lets an invitee join only with a provider while password is off", async () => {
	passwordEnabled = false;
	open("/invite/tok?error=SIGN_IN_NOT_ALLOWED");
	expect(
		await screen.findByRole("button", { name: "Join with Google" }),
	).toBeDefined();
	expect(screen.getByRole("alert").textContent).toContain(
		`Try again with the account of ${INVITED}.`,
	);
	expect(button("Join")).toBeNull();
	expect(screen.queryByLabelText("Name")).toBeNull();
	expect(screen.getByText(/Your name comes from that account/)).toBeDefined();
});

const methodSwitch = (name: string) =>
	screen.findByRole<HTMLButtonElement>("switch", { name });

it("confirms turning password off with the number of people it moves", async () => {
	users = [
		user("me", ["google"], { isAdmin: true }),
		user("a", []),
		user("b", []),
		user("stopped", [], { disabled: true }),
		user("provider-only", ["github"], { hasPassword: false }),
	];
	openSignedIn("/settings/email-sign-in");
	fireEvent.click(await methodSwitch("Password"));
	const dialog = await screen.findByRole("alertdialog");
	expect(dialog.textContent).toContain("The 2 people who use only a password");
	expect(patches).toEqual([]);
	fireEvent.click(within(dialog).getByRole("button", { name: "Turn off" }));
	await waitFor(() => expect(patches).toEqual([{ passwordEnabled: false }]));
});

it("turns password on without asking", async () => {
	passwordEnabled = false;
	openSignedIn("/settings/email-sign-in");
	fireEvent.click(await methodSwitch("Password"));
	await waitFor(() => expect(patches).toEqual([{ passwordEnabled: true }]));
	expect(screen.queryByRole("alertdialog")).toBeNull();
});

it("locks the password switch until going without is safe", async () => {
	google = false;
	github = false;
	openSignedIn("/settings/email-sign-in");
	expect((await methodSwitch("Password")).disabled).toBe(true);
	expect(screen.getByText(/Turn on Google or GitHub first/)).toBeDefined();
	cleanup();
	queryClient.clear();

	github = true;
	openSignedIn("/settings/email-sign-in");
	expect((await methodSwitch("Password")).disabled).toBe(true);
	expect(screen.getByText(/first add Google or GitHub/)).toBeDefined();
});

it("locks the provider that is the last way in while password is off", async () => {
	passwordEnabled = false;
	openSignedIn("/settings/email-sign-in");
	// The admin signs in with Google only.
	expect((await methodSwitch("Google")).disabled).toBe(true);
	expect((await methodSwitch("GitHub")).disabled).toBe(false);
	expect(screen.getByText(/this is your only way in/)).toBeDefined();
	cleanup();
	queryClient.clear();

	github = false;
	openSignedIn("/settings/email-sign-in");
	expect((await methodSwitch("Google")).disabled).toBe(true);
	expect(screen.getByText(/the last way in can't be turned off/)).toBeDefined();
});

it("saves only the Google domains from their own form", async () => {
	openSignedIn("/settings/email-sign-in");
	const domains = await screen.findByLabelText<HTMLTextAreaElement>(
		"Google: who can join without an invitation",
	);
	const form = within(domains.closest("form") as HTMLFormElement);
	expect(form.queryByRole("switch")).toBeNull();

	fireEvent.change(domains, { target: { value: "example.com" } });
	fireEvent.click(form.getByRole("button", { name: "Discard" }));
	expect(domains.value).toBe("");

	fireEvent.change(domains, { target: { value: "example.com" } });
	fireEvent.click(form.getByRole("button", { name: "Save" }));
	await waitFor(() =>
		expect(patches).toEqual([{ googleAllowedDomains: ["example.com"] }]),
	);
});

it("hides the password card and judges Remove by what works now", async () => {
	passwordEnabled = false;
	github = false;
	auth.listAccounts.mockResolvedValue({
		data: ["credential", "google", "github"].map((providerId) => ({
			id: providerId,
			providerId,
			createdAt: NOW,
		})),
	});
	openSignedIn("/settings/sign-in");
	const [googleRow, githubRow] = await screen.findAllByRole<HTMLButtonElement>(
		"button",
		{ name: "Remove" },
	);
	expect(googleRow?.disabled).toBe(true);
	expect(githubRow?.disabled).toBe(false);
	expect(screen.queryByLabelText("Current password")).toBeNull();
});

it("adds and lists users without passwords while password is off", async () => {
	passwordEnabled = false;
	emailEnabled = false;
	users.push(user("ken", []));
	openSignedIn("/settings/users");
	expect(await screen.findByText("No Google or GitHub yet")).toBeDefined();
	expect(screen.queryByText("Password")).toBeNull();

	fireEvent.change(screen.getByLabelText("Email"), {
		target: { value: "ken@example.com" },
	});
	fireEvent.change(screen.getByLabelText("Name"), {
		target: { value: "Ken" },
	});
	fireEvent.click(screen.getByRole("button", { name: "Add" }));
	expect(await screen.findByText("User added.")).toBeDefined();
	expect(screen.queryByRole("dialog")).toBeNull();
});
