import { expect, it } from "vitest";

import { runCli } from "../cli";
import { saveSignin } from "../signin-credentials";
import {
	commentFixture,
	createTestContext,
	fakeApi,
	mailItemFixture,
	reportFixture,
} from "../test-helpers";

function loggedIn(configDir: string): void {
	saveSignin(configDir, {
		baseUrl: "https://spantail.example.com",
		machineName: "test-machine",
		ingestToken: "spantail_uit_test",
		apiToken: "spantail_dat_test",
	});
}

// Every discussion command takes a report id and resolves the report's current
// content version first (threads are per version), so each fake API also
// serves GET /reports/rep-1 (whose fixture carries reportContentId rep-1-v1).
const reportLookup = { path: "/reports/rep-1", body: reportFixture() };

it("shows reactions and comments", async () => {
	const api = fakeApi([
		reportLookup,
		{
			path: "/report-contents/rep-1-v1/discussion",
			body: {
				shared: true,
				reactions: [
					{
						emoji: "+1",
						count: 2,
						reactedByMe: true,
						userNames: ["Alice", "Bob"],
					},
				],
				comments: [
					commentFixture(),
					commentFixture({
						id: "com-2",
						body: "Edited later",
						updatedAt: "2026-06-14T11:00:00Z",
						reactions: [
							{
								emoji: "heart",
								count: 1,
								reactedByMe: false,
								userNames: ["Alice"],
							},
						],
					}),
				],
			},
		},
	]);
	const { ctx, stdout, configDir } = createTestContext({ fetch: api.fetch });
	loggedIn(configDir);

	expect(await runCli(["report", "discussion", "rep-1"], ctx)).toBe(0);
	const text = stdout.text();
	expect(text).toContain("Reactions: +1 x2 (Alice, Bob)");
	expect(text).toContain("com-1  Bob  2026-06-14T10:00:00Z");
	expect(text).toContain("Nice work!");
	expect(text).toContain("com-2  Bob  2026-06-14T10:00:00Z (edited)");
	expect(text).toContain("  reactions: heart x1 (Alice)");
});

it("falls back to a mailbox message id for a recipient", async () => {
	// A recipient cannot read the report itself (404), so the id resolves
	// through their mailbox message to the delivered version's thread.
	const api = fakeApi([
		{ path: "/messages/msg-1", body: mailItemFixture({ id: "msg-1" }) },
		{
			path: "/report-contents/rep-1-v1/discussion",
			body: { shared: true, reactions: [], comments: [commentFixture()] },
		},
	]);
	const { ctx, stdout, configDir } = createTestContext({ fetch: api.fetch });
	loggedIn(configDir);

	expect(await runCli(["report", "discussion", "msg-1"], ctx)).toBe(0);
	expect(stdout.text()).toContain("Nice work!");
	expect(api.calls.map((call) => call.url.pathname)).toEqual([
		"/api/v2/reports/msg-1",
		"/api/v2/messages/msg-1",
		"/api/v2/report-contents/rep-1-v1/discussion",
	]);
});

it("explains an empty discussion of an unsent report", async () => {
	const api = fakeApi([
		reportLookup,
		{
			path: "/report-contents/rep-1-v1/discussion",
			body: { shared: false, reactions: [], comments: [] },
		},
	]);
	const { ctx, stdout, stderr, configDir } = createTestContext({
		fetch: api.fetch,
	});
	loggedIn(configDir);

	expect(await runCli(["report", "discussion", "rep-1"], ctx)).toBe(0);
	expect(stdout.text()).toBe("");
	expect(stderr.text()).toContain("has not been sent");
});

it("adds a comment", async () => {
	const api = fakeApi([
		reportLookup,
		{
			method: "POST",
			path: "/report-contents/rep-1-v1/comments",
			body: commentFixture({ id: "com-9" }),
		},
	]);
	const { ctx, stdout, configDir } = createTestContext({ fetch: api.fetch });
	loggedIn(configDir);

	expect(await runCli(["report", "comment", "rep-1", "Looks good"], ctx)).toBe(
		0,
	);
	const post = api.calls.find((call) => call.method === "POST");
	expect(post?.body).toEqual({ body: "Looks good" });
	expect(stdout.text()).toBe("Added comment com-9\n");
});

it("edits a comment", async () => {
	const api = fakeApi([
		reportLookup,
		{
			method: "PATCH",
			path: "/report-contents/rep-1-v1/comments/com-1",
			body: commentFixture(),
		},
	]);
	const { ctx, stdout, configDir } = createTestContext({ fetch: api.fetch });
	loggedIn(configDir);

	expect(
		await runCli(
			["report", "comment", "rep-1", "--edit", "com-1", "New text"],
			ctx,
		),
	).toBe(0);
	const patch = api.calls.find((call) => call.method === "PATCH");
	expect(patch?.body).toEqual({ body: "New text" });
	expect(stdout.text()).toBe("Updated comment com-1\n");
});

it("deletes a comment after confirmation", async () => {
	const api = fakeApi([
		reportLookup,
		{
			method: "DELETE",
			path: "/report-contents/rep-1-v1/comments/com-1",
			body: {},
		},
	]);
	const { ctx, stdout, configDir } = createTestContext({
		fetch: api.fetch,
		answers: ["y"],
	});
	loggedIn(configDir);

	expect(
		await runCli(["report", "comment", "rep-1", "--delete", "com-1"], ctx),
	).toBe(0);
	expect(api.calls.some((call) => call.method === "DELETE")).toBe(true);
	expect(stdout.text()).toBe("Deleted comment com-1\n");
});

it("rejects --edit combined with --delete", async () => {
	const { ctx, stderr, configDir } = createTestContext();
	loggedIn(configDir);
	expect(
		await runCli(
			["report", "comment", "rep-1", "--edit", "a", "--delete", "b"],
			ctx,
		),
	).toBe(2);
	expect(stderr.text()).toContain("mutually exclusive");
});

// The discussion as the caller sees it before reacting: a heart of theirs
// on the body, and a thumbs-down of theirs on comment com-1.
const reactedDiscussion = {
	path: "/report-contents/rep-1-v1/discussion",
	body: {
		shared: true,
		reactions: [
			{ emoji: "heart", count: 1, reactedByMe: true, userNames: ["Me"] },
		],
		comments: [
			{
				id: "com-1",
				reactions: [
					{ emoji: "-1", count: 1, reactedByMe: true, userNames: ["Me"] },
				],
			},
		],
	},
};

it("adds a reaction on the report body that the caller has not given", async () => {
	const api = fakeApi([
		reportLookup,
		reactedDiscussion,
		{
			method: "PUT",
			path: "/report-contents/rep-1-v1/reactions/rocket",
			body: [
				{ emoji: "rocket", count: 1, reactedByMe: true, userNames: ["Me"] },
			],
		},
	]);
	const { ctx, stdout, configDir } = createTestContext({ fetch: api.fetch });
	loggedIn(configDir);

	expect(await runCli(["report", "react", "rep-1", "rocket"], ctx)).toBe(0);
	expect(api.calls.some((call) => call.method === "PUT")).toBe(true);
	expect(stdout.text()).toBe("Added rocket (now x1)\n");
});

it("removes a reaction the caller already gave on a comment", async () => {
	const api = fakeApi([
		reportLookup,
		reactedDiscussion,
		{
			method: "DELETE",
			path: "/report-contents/rep-1-v1/comments/com-1/reactions/-1",
			body: [],
		},
	]);
	const { ctx, stdout, configDir } = createTestContext({ fetch: api.fetch });
	loggedIn(configDir);

	expect(
		await runCli(
			["report", "react", "rep-1", "thumbs-down", "--comment", "com-1"],
			ctx,
		),
	).toBe(0);
	expect(api.calls.some((call) => call.method === "DELETE")).toBe(true);
	expect(stdout.text()).toBe("Removed -1\n");
});

it("rejects an unknown emoji naming the choices", async () => {
	const { ctx, stderr, configDir } = createTestContext();
	loggedIn(configDir);
	expect(await runCli(["report", "react", "rep-1", "sparkles"], ctx)).toBe(2);
	expect(stderr.text()).toContain('invalid emoji "sparkles"');
	expect(stderr.text()).toContain("thumbs-down");
});
