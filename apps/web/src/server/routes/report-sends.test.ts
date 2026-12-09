import { expect, it } from "vitest";

import {
	apiGet,
	apiJson,
	defaultTemplateId,
	signUpUser,
} from "../../../test/helpers";

interface ReportSend {
	id: string;
	createdAt: string;
	message: string | null;
	recipientNames: string[];
	recipientCount: number;
	readCount: number;
}

/**
 * Owner (bootstrap instance admin) + two eligible recipients + a workspace admin
 * (admin-read of a single-workspace report) + one report in their shared workspace.
 */
async function setup() {
	const owner = await signUpUser("Owner", "owner@example.com");
	const alice = await signUpUser("Alice", "alice@example.com");
	const bob = await signUpUser("Bob", "bob@example.com");
	const wsAdmin = await signUpUser("WsAdmin", "wsadmin@example.com");
	const ws = (await (
		await apiJson(
			"POST",
			"/api/v2/workspaces",
			{ slug: "acme", name: "Acme" },
			owner,
		)
	).json()) as { id: string };
	for (const email of ["alice@example.com", "bob@example.com"]) {
		await apiJson(
			"POST",
			`/api/v2/workspaces/${ws.id}/members`,
			{ email },
			owner,
		);
	}
	await apiJson(
		"POST",
		`/api/v2/workspaces/${ws.id}/members`,
		{ email: "wsadmin@example.com", role: "admin" },
		owner,
	);
	const idOf = async (cookie: string) =>
		(
			(await (await apiGet("/api/v2/me", cookie)).json()) as {
				user: { id: string };
			}
		).user.id;
	const aliceId = await idOf(alice);
	const bobId = await idOf(bob);
	const report = (await (
		await apiJson(
			"POST",
			"/api/v2/reports",
			{
				name: "Daily",
				templateId: await defaultTemplateId(owner),
				filters: { workspaceIds: [ws.id], dateRange: "today" },
			},
			owner,
		)
	).json()) as { id: string };
	return { owner, alice, bob, wsAdmin, report, aliceId, bobId };
}

const sends = async (cookie: string, reportId: string) =>
	(await (
		await apiGet(`/api/v2/reports/${reportId}/sends`, cookie)
	).json()) as ReportSend[];

it("lists one history entry per send batch, with read counts", async () => {
	const { owner, alice, report, aliceId, bobId } = await setup();
	await apiJson(
		"POST",
		`/api/v2/reports/${report.id}/sends`,
		{ recipientUserIds: [aliceId, bobId], message: "Please review" },
		owner,
	);

	const before = await sends(owner, report.id);
	expect(before).toHaveLength(1);
	expect(before[0]?.recipientCount).toBe(2);
	expect([...(before[0]?.recipientNames ?? [])].sort()).toEqual([
		"Alice",
		"Bob",
	]);
	expect(before[0]?.message).toBe("Please review");
	expect(before[0]?.readCount).toBe(0);

	// Alice opens her copy → the batch's read count rises to 1.
	const aliceInbox = (await (
		await apiGet("/api/v2/messages?folder=inbox", alice)
	).json()) as { id: string }[];
	await apiJson(
		"PATCH",
		`/api/v2/messages/${aliceInbox[0]?.id}`,
		{ read: true },
		alice,
	);

	const after = await sends(owner, report.id);
	expect(after[0]?.readCount).toBe(1);
});

it("excludes a self-copy from the recipient list and count", async () => {
	const { owner, report, aliceId } = await setup();
	await apiJson(
		"POST",
		`/api/v2/reports/${report.id}/sends`,
		{ recipientUserIds: [aliceId], sendToSelf: true },
		owner,
	);
	const rows = await sends(owner, report.id);
	expect(rows).toHaveLength(1);
	expect(rows[0]?.recipientCount).toBe(1);
	expect(rows[0]?.recipientNames).toEqual(["Alice"]);
});

it("keeps a self-only send as an entry with zero recipients", async () => {
	const { owner, report } = await setup();
	await apiJson(
		"POST",
		`/api/v2/reports/${report.id}/sends`,
		{ sendToSelf: true },
		owner,
	);
	const rows = await sends(owner, report.id);
	expect(rows).toHaveLength(1);
	expect(rows[0]?.recipientCount).toBe(0);
	expect(rows[0]?.recipientNames).toEqual([]);
	expect(rows[0]?.readCount).toBe(0);
});

it("does not reveal another user's report send history", async () => {
	const { alice, report } = await setup();
	const res = await apiGet(`/api/v2/reports/${report.id}/sends`, alice);
	expect(res.status).toBe(404);
});

it("revokes instance-scope send history when a rendered workspace is left", async () => {
	// A separate cast from setup(): the owner must not be the bootstrap instance
	// admin, whose read access survives losing a membership.
	const admin = await signUpUser("Admin", "admin@example.com");
	const other = await signUpUser("Other", "other@example.com");
	const ws = (await (
		await apiJson(
			"POST",
			"/api/v2/workspaces",
			{ slug: "acme", name: "Acme" },
			admin,
		)
	).json()) as { id: string };
	await apiJson(
		"POST",
		`/api/v2/workspaces/${ws.id}/members`,
		{ email: "other@example.com" },
		admin,
	);

	// An instance-scope report stores an empty filter, so gating the send history
	// on it would check nothing; the gate must fall back to the frozen render scope.
	const report = (await (
		await apiJson(
			"POST",
			"/api/v2/reports",
			{
				name: "Instance mine",
				templateId: await defaultTemplateId(other),
				filters: { workspaceIds: [], dateRange: "today" },
			},
			other,
		)
	).json()) as { id: string; filters: { workspaceIds: string[] } };
	expect(report.filters.workspaceIds).toEqual([]);
	expect(
		(await apiGet(`/api/v2/reports/${report.id}/sends`, other)).status,
	).toBe(200);

	const me = (await (await apiGet("/api/v2/me", other)).json()) as {
		user: { id: string };
	};
	expect(
		(
			await apiJson(
				"DELETE",
				`/api/v2/workspaces/${ws.id}/members/${me.user.id}`,
				undefined,
				admin,
			)
		).status,
	).toBe(204);

	// Frozen scope was [ws]; after leaving it, the send history is revoked too —
	// the same gate GET /:id applies to the report itself.
	expect(
		(await apiGet(`/api/v2/reports/${report.id}/sends`, other)).status,
	).toBe(403);
});

it("lets a workspace admin read the owner's send history but redacts read state", async () => {
	const { owner, alice, wsAdmin, report, aliceId } = await setup();
	await apiJson(
		"POST",
		`/api/v2/reports/${report.id}/sends`,
		{ recipientUserIds: [aliceId] },
		owner,
	);
	// Alice opens her copy, so the owner's history shows one read.
	const aliceInbox = (await (
		await apiGet("/api/v2/messages?folder=inbox", alice)
	).json()) as { id: string }[];
	await apiJson(
		"PATCH",
		`/api/v2/messages/${aliceInbox[0]?.id}`,
		{ read: true },
		alice,
	);

	// wsAdmin never sent this report, but reads it (R*); the history is scoped to
	// the report's owner as sender, so it still lists the owner's send — but the
	// recipient's read state is redacted (the admin is not the recipient).
	const adminRows = await sends(wsAdmin, report.id);
	expect(adminRows).toHaveLength(1);
	expect(adminRows[0]?.recipientCount).toBe(1);
	expect(adminRows[0]?.recipientNames).toEqual(["Alice"]);
	expect(adminRows[0]?.readCount).toBe(0);

	// The owner sees the true read count.
	const ownerRows = await sends(owner, report.id);
	expect(ownerRows[0]?.readCount).toBe(1);
});
