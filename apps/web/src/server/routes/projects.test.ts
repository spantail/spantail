import { env } from "cloudflare:workers";
import { expect, it } from "vitest";

import { apiGet, apiJson, appFetch, signUpUser } from "../../../test/helpers";

async function setup() {
	const admin = await signUpUser("Admin", "admin@example.com");
	const ws = (await (
		await apiJson(
			"POST",
			"/api/v2/workspaces",
			{ slug: "acme", name: "Acme" },
			admin,
		)
	).json()) as { id: string };
	return { admin, ws };
}

it("creates, lists, and guards projects", async () => {
	const { admin, ws } = await setup();
	const member = await signUpUser("Member", "member@example.com");
	await apiJson(
		"POST",
		`/api/v2/workspaces/${ws.id}/members`,
		{ email: "member@example.com" },
		admin,
	);

	const created = await apiJson(
		"POST",
		`/api/v2/workspaces/${ws.id}/projects`,
		{ slug: "spantail", name: "Spantail", description: "Work logging" },
		admin,
	);
	expect(created.status).toBe(201);
	const project = (await created.json()) as { id: string; status: string };
	expect(project.status).toBe("active");

	const dup = await apiJson(
		"POST",
		`/api/v2/workspaces/${ws.id}/projects`,
		{ slug: "spantail", name: "Other" },
		admin,
	);
	expect(dup.status).toBe(409);

	const memberCreate = await apiJson(
		"POST",
		`/api/v2/workspaces/${ws.id}/projects`,
		{ slug: "side", name: "Side" },
		member,
	);
	expect(memberCreate.status).toBe(403);

	const listed = (await (
		await apiGet(`/api/v2/workspaces/${ws.id}/projects`, member)
	).json()) as unknown[];
	expect(listed).toHaveLength(1);

	const fetched = await apiGet(`/api/v2/projects/${project.id}`, member);
	expect(fetched.status).toBe(200);
});

it("archives a project via status and hides nothing from members", async () => {
	const { admin, ws } = await setup();
	const created = (await (
		await apiJson(
			"POST",
			`/api/v2/workspaces/${ws.id}/projects`,
			{ slug: "spantail", name: "Spantail" },
			admin,
		)
	).json()) as { id: string };

	const archived = await apiJson(
		"PATCH",
		`/api/v2/projects/${created.id}`,
		{ status: "archived" },
		admin,
	);
	expect(archived.status).toBe(200);
	const body = (await archived.json()) as {
		status: string;
		archivedAt: string | null;
	};
	expect(body.status).toBe("archived");
	expect(body.archivedAt).not.toBeNull();

	const outsider = await signUpUser("Outsider", "outsider@example.com");
	const denied = await apiGet(`/api/v2/projects/${created.id}`, outsider);
	expect(denied.status).toBe(404);
});

it("updates a project's name, slug, color and description", async () => {
	const { admin, ws } = await setup();
	const project = (await (
		await apiJson(
			"POST",
			`/api/v2/workspaces/${ws.id}/projects`,
			{ slug: "spantail", name: "Spantail" },
			admin,
		)
	).json()) as { id: string };

	const updated = await apiJson(
		"PATCH",
		`/api/v2/projects/${project.id}`,
		{
			name: "Spantail Web",
			slug: "spantail-web",
			description: "The web client",
			hue: 200,
		},
		admin,
	);
	expect(updated.status).toBe(200);
	const body = (await updated.json()) as {
		name: string;
		slug: string;
		description: string | null;
		hue: number | null;
	};
	expect(body.name).toBe("Spantail Web");
	expect(body.slug).toBe("spantail-web");
	expect(body.description).toBe("The web client");
	expect(body.hue).toBe(200);
});

it("creates a project with an explicit colour hue and symbol", async () => {
	const { admin, ws } = await setup();
	const created = await apiJson(
		"POST",
		`/api/v2/workspaces/${ws.id}/projects`,
		{ slug: "spantail", name: "Spantail", hue: 160, symbol: "star" },
		admin,
	);
	expect(created.status).toBe(201);
	const project = (await created.json()) as {
		hue: number | null;
		symbol: string;
	};
	expect(project.hue).toBe(160);
	expect(project.symbol).toBe("star");
});

it("defaults a project's symbol to circle when omitted", async () => {
	const { admin, ws } = await setup();
	const created = await apiJson(
		"POST",
		`/api/v2/workspaces/${ws.id}/projects`,
		{ slug: "spantail", name: "Spantail" },
		admin,
	);
	expect(created.status).toBe(201);
	const project = (await created.json()) as { symbol: string };
	expect(project.symbol).toBe("circle");
});

it("lists projects by name, ignoring letter case", async () => {
	const { admin, ws } = await setup();
	for (const name of ["beta", "Charlie", "Alpha"]) {
		await apiJson(
			"POST",
			`/api/v2/workspaces/${ws.id}/projects`,
			{ slug: name.toLowerCase(), name },
			admin,
		);
	}
	const res = await apiGet(`/api/v2/workspaces/${ws.id}/projects`, admin);
	const names = ((await res.json()) as { name: string }[]).map((p) => p.name);
	expect(names).toEqual(["Alpha", "beta", "Charlie"]);
});

it("rejects updating a slug to one already used in the workspace", async () => {
	const { admin, ws } = await setup();
	await apiJson(
		"POST",
		`/api/v2/workspaces/${ws.id}/projects`,
		{ slug: "alpha", name: "Alpha" },
		admin,
	);
	const beta = (await (
		await apiJson(
			"POST",
			`/api/v2/workspaces/${ws.id}/projects`,
			{ slug: "beta", name: "Beta" },
			admin,
		)
	).json()) as { id: string };

	const conflict = await apiJson(
		"PATCH",
		`/api/v2/projects/${beta.id}`,
		{ slug: "alpha" },
		admin,
	);
	expect(conflict.status).toBe(409);
});

it("deletes an archived project and orphans its entries instead of cascading", async () => {
	const { admin, ws } = await setup();
	const project = (await (
		await apiJson(
			"POST",
			`/api/v2/workspaces/${ws.id}/projects`,
			{ slug: "spantail", name: "Spantail" },
			admin,
		)
	).json()) as { id: string };
	const entry = (await (
		await apiJson(
			"POST",
			"/api/v2/work-entries",
			{
				workspaceId: ws.id,
				projectId: project.id,
				durationMinutes: 60,
				description: "Logged against a soon-deleted project",
			},
			admin,
		)
	).json()) as { id: string };

	// Active projects cannot be deleted; archive first.
	const tooEarly = await apiJson(
		"DELETE",
		`/api/v2/projects/${project.id}`,
		undefined,
		admin,
	);
	expect(tooEarly.status).toBe(409);

	await apiJson(
		"PATCH",
		`/api/v2/projects/${project.id}`,
		{ status: "archived" },
		admin,
	);
	const deleted = await apiJson(
		"DELETE",
		`/api/v2/projects/${project.id}`,
		undefined,
		admin,
	);
	expect(deleted.status).toBe(204);

	// The project is gone...
	expect((await apiGet(`/api/v2/projects/${project.id}`, admin)).status).toBe(
		404,
	);
	// ...but its entry survives with a null projectId (ON DELETE SET NULL).
	const entries = (await (
		await apiGet(`/api/v2/work-entries?workspaceId=${ws.id}`, admin)
	).json()) as Array<{ id: string; projectId: string | null }>;
	const survivor = entries.find((e) => e.id === entry.id);
	expect(survivor).toBeDefined();
	expect(survivor?.projectId).toBeNull();
});

it("forbids non-admins from deleting projects", async () => {
	const { admin, ws } = await setup();
	const member = await signUpUser("Member", "member@example.com");
	await apiJson(
		"POST",
		`/api/v2/workspaces/${ws.id}/members`,
		{ email: "member@example.com" },
		admin,
	);
	const project = (await (
		await apiJson(
			"POST",
			`/api/v2/workspaces/${ws.id}/projects`,
			{ slug: "spantail", name: "Spantail" },
			admin,
		)
	).json()) as { id: string };
	await apiJson(
		"PATCH",
		`/api/v2/projects/${project.id}`,
		{ status: "archived" },
		admin,
	);

	const denied = await apiJson(
		"DELETE",
		`/api/v2/projects/${project.id}`,
		undefined,
		member,
	);
	expect(denied.status).toBe(403);
});

function putIcon(
	id: string,
	body: BodyInit,
	contentType: string,
	cookie: string,
) {
	return appFetch(`/api/v2/projects/${id}/icon`, {
		method: "PUT",
		headers: { "content-type": contentType, cookie },
		body,
	});
}

it("uploads, serves, and removes a project icon", async () => {
	const { admin, ws } = await setup();
	const member = await signUpUser("Member", "member@example.com");
	await apiJson(
		"POST",
		`/api/v2/workspaces/${ws.id}/members`,
		{ email: "member@example.com" },
		admin,
	);
	const project = (await (
		await apiJson(
			"POST",
			`/api/v2/workspaces/${ws.id}/projects`,
			{ slug: "spantail", name: "Spantail" },
			admin,
		)
	).json()) as { id: string; iconUrl: string | null };
	expect(project.iconUrl).toBeNull();

	const bytes = new Uint8Array([1, 2, 3, 4, 5]);
	// Only workspace admins manage the icon; bad types and sizes are rejected.
	expect((await putIcon(project.id, bytes, "image/png", member)).status).toBe(
		403,
	);
	expect((await putIcon(project.id, "x", "image/svg+xml", admin)).status).toBe(
		415,
	);
	const tooBig = new Uint8Array(1024 * 1024 + 1);
	expect((await putIcon(project.id, tooBig, "image/png", admin)).status).toBe(
		413,
	);

	const uploaded = await putIcon(project.id, bytes, "image/png", admin);
	expect(uploaded.status).toBe(200);
	const { iconUrl } = (await uploaded.json()) as { iconUrl: string | null };
	expect(iconUrl).toMatch(
		new RegExp(`^/api/v2/projects/${project.id}/icon\\?v=`),
	);

	// Any workspace member can see it, as they can see the project.
	const served = await apiGet(`/api/v2/projects/${project.id}/icon`, member);
	expect(served.status).toBe(200);
	expect(served.headers.get("content-type")).toBe("image/png");
	expect(new Uint8Array(await served.arrayBuffer())).toEqual(bytes);
	const outsider = await signUpUser("Outsider", "outsider@example.com");
	expect(
		(await apiGet(`/api/v2/projects/${project.id}/icon`, outsider)).status,
	).toBe(404);

	const removed = await apiJson(
		"DELETE",
		`/api/v2/projects/${project.id}/icon`,
		undefined,
		admin,
	);
	expect(removed.status).toBe(204);
	expect(
		(
			(await (
				await apiGet(`/api/v2/projects/${project.id}`, admin)
			).json()) as {
				iconUrl: string | null;
			}
		).iconUrl,
	).toBeNull();
	expect(
		(await apiGet(`/api/v2/projects/${project.id}/icon`, admin)).status,
	).toBe(404);
});

it("deletes a project's icon with the project and with its workspace", async () => {
	const { admin, ws } = await setup();
	const create = async (slug: string) =>
		(await (
			await apiJson(
				"POST",
				`/api/v2/workspaces/${ws.id}/projects`,
				{ slug, name: slug },
				admin,
			)
		).json()) as { id: string };
	const first = await create("first");
	const second = await create("second");
	const png = new Uint8Array([1, 2, 3]);
	await putIcon(first.id, png, "image/png", admin);
	await putIcon(second.id, png, "image/png", admin);

	await apiJson(
		"PATCH",
		`/api/v2/projects/${first.id}`,
		{ status: "archived" },
		admin,
	);
	const deleted = await apiJson(
		"DELETE",
		`/api/v2/projects/${first.id}`,
		undefined,
		admin,
	);
	expect(deleted.status).toBe(204);
	expect(await env.UPLOADS.head(`projects/${first.id}/icon`)).toBeNull();
	expect(await env.UPLOADS.head(`projects/${second.id}/icon`)).not.toBeNull();

	const wsDeleted = await apiJson(
		"DELETE",
		`/api/v2/workspaces/${ws.id}`,
		undefined,
		admin,
	);
	expect(wsDeleted.status).toBe(204);
	expect(await env.UPLOADS.head(`projects/${second.id}/icon`)).toBeNull();
});

it("requires the admin token scope for a workspace admin's project writes", async () => {
	const { admin, ws } = await setup();
	// A write-scope (non-admin) token of the workspace admin: the role alone is
	// not enough, as for other workspace-admin writes.
	const { token } = (await (
		await apiJson(
			"POST",
			"/api/v2/tokens",
			{ name: "rw", scopes: ["read", "write"] },
			admin,
		)
	).json()) as { token: string };
	const res = await appFetch(`/api/v2/workspaces/${ws.id}/projects`, {
		method: "POST",
		headers: {
			authorization: `Bearer ${token}`,
			"content-type": "application/json",
		},
		body: JSON.stringify({ slug: "app", name: "App" }),
	});
	expect(res.status).toBe(403);
	expect(await res.json()).toMatchObject({
		error: { code: "insufficient_scope" },
	});
});

it("keeps an archived workspace's linked repositories read-only", async () => {
	const { admin, ws } = await setup();
	const project = (await (
		await apiJson(
			"POST",
			`/api/v2/workspaces/${ws.id}/projects`,
			{ slug: "app", name: "App" },
			admin,
		)
	).json()) as { id: string };
	await apiJson(
		"PATCH",
		`/api/v2/workspaces/${ws.id}`,
		{ archived: true },
		admin,
	);
	const res = await apiJson(
		"POST",
		`/api/v2/workspaces/${ws.id}/linked-repositories`,
		{ repoFullName: "acme/app", projectId: project.id },
		admin,
	);
	expect(res.status).toBe(409);
});
