import { env } from "cloudflare:workers";
import type { ApproveCredentialInput } from "@spantail/core";
import {
	createDb,
	listNamedCredentialSelections,
	removeMember,
	schema,
} from "@spantail/db";
import { expect, it } from "vitest";

import {
	apiGet,
	apiJson,
	appFetch,
	defaultTemplateId,
	insertAgentSession,
	issueAccessToken,
	signInDevice,
	signUpUser,
} from "../../../test/helpers";

// A credential limited to selected workspaces and projects
// (docs/permissions.md, Credentials). The first user signed up is the
// instance admin; `ada` is a plain workspace member.

type Id = { id: string };

async function setup() {
	const admin = await signUpUser("Admin", "admin@example.com");
	const ada = await signUpUser("Ada", "ada@example.com");
	const adaId = (
		(await (await apiGet("/api/v2/me", ada)).json()) as { user: Id }
	).user.id;
	const mkWorkspace = async (slug: string) =>
		(await (
			await apiJson("POST", "/api/v2/workspaces", { slug, name: slug }, admin)
		).json()) as Id;
	const acme = await mkWorkspace("acme");
	const globex = await mkWorkspace("globex");
	for (const ws of [acme, globex]) {
		await apiJson(
			"POST",
			`/api/v2/workspaces/${ws.id}/members`,
			{ email: "ada@example.com" },
			admin,
		);
	}
	const mkProject = async (ws: Id, slug: string) =>
		(await (
			await apiJson(
				"POST",
				`/api/v2/workspaces/${ws.id}/projects`,
				{ slug, name: slug, memberUserIds: [adaId] },
				admin,
			)
		).json()) as Id;
	const alpha = await mkProject(acme, "alpha");
	const beta = await mkProject(acme, "beta");
	const gamma = await mkProject(globex, "gamma");
	return { admin, ada, adaId, acme, globex, alpha, beta, gamma };
}

function bearer(token: string, path: string, init: RequestInit = {}) {
	return appFetch(path, {
		...init,
		headers: {
			authorization: `Bearer ${token}`,
			"content-type": "application/json",
			...init.headers,
		},
	});
}

const json = async <T>(res: Response | Promise<Response>) =>
	(await (await res).json()) as T;

function logWork(token: string, workspaceId: string, projectId: string) {
	return bearer(token, "/api/v2/work-entries", {
		method: "POST",
		body: JSON.stringify({
			workspaceId,
			projectId,
			durationMinutes: 30,
			description: `work in ${projectId}`,
		}),
	});
}

/** A work entry without a project, as one orphaned by a deleted project. */
async function insertUnassignedEntry(workspaceId: string, userId: string) {
	await createDb(env.DB).insert(schema.workEntries).values({
		id: crypto.randomUUID(),
		workspaceId,
		projectId: null,
		userId,
		entryDate: "2026-12-01",
		durationMinutes: 15,
		description: "unassigned work",
		tags: [],
		source: "web",
	});
}

const onlyAlpha = (
	s: Awaited<ReturnType<typeof setup>>,
): ApproveCredentialInput => ({
	scopes: ["read", "write"],
	access: {
		mode: "selected",
		workspaces: [{ workspaceId: s.acme.id, projectIds: [s.alpha.id] }],
	},
});

it("limits a device to one project of one workspace", async () => {
	const s = await setup();
	await logWork((await signInDevice(s.ada)).apiToken, s.acme.id, s.beta.id);
	await insertUnassignedEntry(s.acme.id, s.adaId);
	const { apiToken } = await signInDevice(s.ada, onlyAlpha(s));

	// Only the selected workspace is listed; any other answers 404.
	const me = await json<{ memberships: Id[] }>(bearer(apiToken, "/api/v2/me"));
	expect(me.memberships.map((w) => w.id)).toEqual([s.acme.id]);
	const workspaces = await json<Id[]>(bearer(apiToken, "/api/v2/workspaces"));
	expect(workspaces.map((w) => w.id)).toEqual([s.acme.id]);
	expect(
		(await bearer(apiToken, `/api/v2/workspaces/${s.globex.id}`)).status,
	).toBe(404);
	expect(
		(await bearer(apiToken, `/api/v2/work-entries?workspaceId=${s.globex.id}`))
			.status,
	).toBe(404);

	// Entries: written and read only in the selected project; none without one.
	expect((await logWork(apiToken, s.acme.id, s.alpha.id)).status).toBe(201);
	expect((await logWork(apiToken, s.acme.id, s.beta.id)).status).toBe(404);
	const entries = await json<Array<{ projectId: string | null }>>(
		bearer(apiToken, `/api/v2/work-entries?workspaceId=${s.acme.id}`),
	);
	expect(entries.map((e) => e.projectId)).toEqual([s.alpha.id]);
	const search = await json<{ workEntries: Array<{ projectId: string }> }>(
		bearer(apiToken, "/api/v2/search?q=work"),
	);
	expect(search.workEntries.map((e) => e.projectId)).toEqual([s.alpha.id]);

	// The workspace's members and project list stay visible.
	expect(
		(await bearer(apiToken, `/api/v2/workspaces/${s.acme.id}/members`)).status,
	).toBe(200);
	const projects = await json<Id[]>(
		bearer(apiToken, `/api/v2/workspaces/${s.acme.id}/projects`),
	);
	expect(projects).toHaveLength(2);
});

it("limits agent activity to the selection, and keeps Other out of reach", async () => {
	const s = await setup();
	await insertAgentSession(s.ada, {
		workspaceId: s.acme.id,
		projectId: s.alpha.id,
		sessionId: "in-alpha",
	});
	await insertAgentSession(s.ada, {
		workspaceId: s.acme.id,
		projectId: s.beta.id,
		sessionId: "in-beta",
	});
	await insertAgentSession(s.ada, {
		workspaceId: s.acme.id,
		sessionId: "no-project",
	});
	const { apiToken } = await signInDevice(s.ada, onlyAlpha(s));

	const list = (path: string) =>
		json<Array<{ id: string; projectId: string | null }>>(
			bearer(apiToken, path),
		);
	expect(
		(await list(`/api/v2/agent-sessions?workspaceId=${s.acme.id}`)).map(
			(row) => row.projectId,
		),
	).toEqual([s.alpha.id]);
	expect(
		(await list("/api/v2/agent-sessions?scope=mine")).map((r) => r.projectId),
	).toEqual([s.alpha.id]);
	// Other has no workspace: only a credential with access to everything.
	expect(
		(await bearer(apiToken, "/api/v2/agent-sessions?destination=other")).status,
	).toBe(403);

	const all = await signInDevice(s.ada);
	const rows = await json<Array<{ id: string; projectId: string | null }>>(
		bearer(all.apiToken, `/api/v2/agent-sessions?workspaceId=${s.acme.id}`),
	);
	expect(rows).toHaveLength(3);
	const beta = rows.find((row) => row.projectId === s.beta.id);
	expect(
		(await bearer(apiToken, `/api/v2/agent-sessions/${beta?.id}`)).status,
	).toBe(404);
});

it("reaches a whole workspace, its new projects and unassigned entries included", async () => {
	const s = await setup();
	await insertUnassignedEntry(s.acme.id, s.adaId);
	const { apiToken } = await signInDevice(s.ada, {
		scopes: ["read", "write"],
		access: {
			mode: "selected",
			workspaces: [{ workspaceId: s.acme.id, projectIds: null }],
		},
	});
	const later = (await (
		await apiJson(
			"POST",
			`/api/v2/workspaces/${s.acme.id}/projects`,
			{ slug: "later", name: "later", memberUserIds: [s.adaId] },
			s.admin,
		)
	).json()) as Id;
	expect((await logWork(apiToken, s.acme.id, later.id)).status).toBe(201);
	expect((await logWork(apiToken, s.acme.id, s.beta.id)).status).toBe(201);
	const entries = await json<Array<{ projectId: string | null }>>(
		bearer(apiToken, `/api/v2/work-entries?workspaceId=${s.acme.id}`),
	);
	expect(entries.map((e) => e.projectId).sort()).toEqual(
		[null, later.id, s.beta.id].sort(),
	);
	expect((await logWork(apiToken, s.globex.id, s.gamma.id)).status).toBe(404);
});

it("reaches a report only when it covers nothing outside the selection", async () => {
	const s = await setup();
	const templateId = await defaultTemplateId(s.ada);
	const report = (filters: object) => ({
		name: "Report",
		templateId,
		filters: { dateRange: "this_month", ...filters },
	});
	const create = (cookieOrToken: string, filters: object, token = false) =>
		token
			? bearer(cookieOrToken, "/api/v2/reports", {
					method: "POST",
					body: JSON.stringify(report(filters)),
				})
			: apiJson("POST", "/api/v2/reports", report(filters), cookieOrToken);
	// Reports the person made in the browser.
	const wholeWorkspace = await json<Id>(
		create(s.ada, { workspaceIds: [s.acme.id] }),
	);
	const alphaOnly = await json<Id>(
		create(s.ada, { workspaceIds: [s.acme.id], projectIds: [s.alpha.id] }),
	);
	await create(s.ada, { workspaceIds: [] });

	const { apiToken } = await signInDevice(s.ada, onlyAlpha(s));
	const listed = await json<Id[]>(bearer(apiToken, "/api/v2/reports"));
	expect(listed.map((r) => r.id)).toEqual([alphaOnly.id]);
	expect(
		(await bearer(apiToken, `/api/v2/reports/${alphaOnly.id}`)).status,
	).toBe(200);
	expect(
		(await bearer(apiToken, `/api/v2/reports/${wholeWorkspace.id}`)).status,
	).toBe(404);

	expect(
		(
			await create(
				apiToken,
				{ workspaceIds: [s.acme.id], projectIds: [s.alpha.id] },
				true,
			)
		).status,
	).toBe(201);
	for (const filters of [
		{ workspaceIds: [s.acme.id] },
		{ workspaceIds: [s.acme.id], projectIds: [s.alpha.id, s.beta.id] },
		{ workspaceIds: [] },
	]) {
		expect((await create(apiToken, filters, true)).status).toBe(403);
	}
});

it("judges a delivered report by the version it carries, not a later edit", async () => {
	const s = await setup();
	const templateId = await defaultTemplateId(s.ada);
	const body = (filters: object) => ({
		name: "Report",
		templateId,
		filters: { dateRange: "this_month", ...filters },
	});
	const report = await json<Id>(
		apiJson(
			"POST",
			"/api/v2/reports",
			body({ workspaceIds: [s.acme.id] }),
			s.ada,
		),
	);
	const send = () =>
		apiJson(
			"POST",
			`/api/v2/reports/${report.id}/sends`,
			{ sendToSelf: true },
			s.ada,
		);
	expect((await send()).status).toBe(201);
	// Narrowed to alpha afterwards: the copy already sent still covers beta.
	const edit = await apiJson(
		"PATCH",
		`/api/v2/reports/${report.id}`,
		body({ workspaceIds: [s.acme.id], projectIds: [s.alpha.id] }),
		s.ada,
	);
	expect(edit.status).toBe(200);
	const [broad] = await json<Id[]>(
		apiGet("/api/v2/messages?folder=inbox", s.ada),
	);

	const { apiToken } = await signInDevice(s.ada, onlyAlpha(s));
	expect(
		await json<Id[]>(bearer(apiToken, "/api/v2/messages?folder=inbox")),
	).toEqual([]);
	expect((await bearer(apiToken, `/api/v2/messages/${broad?.id}`)).status).toBe(
		404,
	);
	// The narrowed version, once sent, is reached.
	expect((await send()).status).toBe(201);
	expect(
		await json<Id[]>(bearer(apiToken, "/api/v2/messages?folder=inbox")),
	).toHaveLength(1);
	// The send history keeps only the batch of the covered version.
	expect(
		await json<Id[]>(apiGet(`/api/v2/reports/${report.id}/sends`, s.ada)),
	).toHaveLength(2);
	expect(
		await json<Id[]>(bearer(apiToken, `/api/v2/reports/${report.id}/sends`)),
	).toHaveLength(1);
});

it("keeps an admin's read of an older version's discussion to the selection", async () => {
	const s = await setup();
	const templateId = await defaultTemplateId(s.ada);
	const body = (filters: object) => ({
		name: "Report",
		templateId,
		filters: { dateRange: "this_month", ...filters },
	});
	type Report = Id & { reportContentId: string };
	const broad = await json<Report>(
		apiJson(
			"POST",
			"/api/v2/reports",
			body({ workspaceIds: [s.acme.id] }),
			s.ada,
		),
	);
	// Narrowed to alpha: the report now passes, its broad version does not.
	const narrowed = await json<Report>(
		apiJson(
			"PATCH",
			`/api/v2/reports/${broad.id}`,
			body({ workspaceIds: [s.acme.id], projectIds: [s.alpha.id] }),
			s.ada,
		),
	);
	expect(narrowed.reportContentId).not.toBe(broad.reportContentId);
	const discussion = (id: string) => `/api/v2/report-contents/${id}/discussion`;
	expect(
		(await apiGet(discussion(broad.reportContentId), s.admin)).status,
	).toBe(200);

	// The admin is no participant, so this is the admin read path.
	const { apiToken } = await signInDevice(s.admin, {
		scopes: ["read", "admin"],
		access: {
			mode: "selected",
			workspaces: [{ workspaceId: s.acme.id, projectIds: [s.alpha.id] }],
		},
	});
	expect(
		(await bearer(apiToken, discussion(narrowed.reportContentId))).status,
	).toBe(200);
	expect(
		(await bearer(apiToken, discussion(broad.reportContentId))).status,
	).toBe(404);
});

it("keeps a workspace admin's read of an older delivery to the selection", async () => {
	const s = await setup();
	const templateId = await defaultTemplateId(s.ada);
	const body = (filters: object) => ({
		name: "Report",
		templateId,
		filters: { dateRange: "this_month", ...filters },
	});
	const report = await json<Id>(
		apiJson(
			"POST",
			"/api/v2/reports",
			body({ workspaceIds: [s.acme.id] }),
			s.ada,
		),
	);
	const send = async () => {
		await apiJson(
			"POST",
			`/api/v2/reports/${report.id}/sends`,
			{ sendToSelf: true },
			s.ada,
		);
		const [latest] = await json<Id[]>(
			apiGet("/api/v2/messages?folder=inbox", s.ada),
		);
		return latest?.id;
	};
	const broad = await send();
	await apiJson(
		"PATCH",
		`/api/v2/reports/${report.id}`,
		body({ workspaceIds: [s.acme.id], projectIds: [s.alpha.id] }),
		s.ada,
	);
	const narrowed = await send();
	expect(narrowed).not.toBe(broad);
	expect((await apiGet(`/api/v2/messages/${broad}`, s.admin)).status).toBe(200);

	// Without `admin` the instance admin acts as the workspace owner only.
	const { apiToken } = await signInDevice(s.admin, {
		scopes: ["read"],
		access: {
			mode: "selected",
			workspaces: [{ workspaceId: s.acme.id, projectIds: [s.alpha.id] }],
		},
	});
	expect((await bearer(apiToken, `/api/v2/messages/${narrowed}`)).status).toBe(
		200,
	);
	expect((await bearer(apiToken, `/api/v2/messages/${broad}`)).status).toBe(
		404,
	);
});

it("narrows a workspace admin's delivery view to the selection", async () => {
	const s = await setup();
	const templateId = await defaultTemplateId(s.ada);
	const sendReport = async (filters: object) => {
		const report = await json<Id>(
			apiJson(
				"POST",
				"/api/v2/reports",
				{
					name: "Report",
					templateId,
					filters: { dateRange: "this_month", ...filters },
				},
				s.ada,
			),
		);
		await apiJson(
			"POST",
			`/api/v2/reports/${report.id}/sends`,
			{ sendToSelf: true },
			s.ada,
		);
	};
	await sendReport({ workspaceIds: [s.acme.id], projectIds: [s.alpha.id] });
	await sendReport({ workspaceIds: [s.acme.id], projectIds: [s.beta.id] });
	const path = `/api/v2/messages?workspaceId=${s.acme.id}`;
	expect(await json<Id[]>(apiGet(path, s.admin))).toHaveLength(2);

	const { apiToken } = await signInDevice(s.admin, {
		scopes: ["read", "admin"],
		access: {
			mode: "selected",
			workspaces: [{ workspaceId: s.acme.id, projectIds: [s.alpha.id] }],
		},
	});
	expect(await json<Id[]>(bearer(apiToken, path))).toHaveLength(1);
});

it("lists only share links to versions the selection covers", async () => {
	const s = await setup();
	const templateId = await defaultTemplateId(s.ada);
	const body = (filters: object) => ({
		name: "Report",
		templateId,
		filters: { dateRange: "this_month", ...filters },
	});
	const report = await json<Id>(
		apiJson(
			"POST",
			"/api/v2/reports",
			body({ workspaceIds: [s.acme.id] }),
			s.ada,
		),
	);
	const share = () =>
		apiJson("POST", `/api/v2/reports/${report.id}/share-links`, {}, s.ada);
	expect((await share()).status).toBe(201);
	await apiJson(
		"PATCH",
		`/api/v2/reports/${report.id}`,
		body({ workspaceIds: [s.acme.id], projectIds: [s.alpha.id] }),
		s.ada,
	);
	expect((await share()).status).toBe(201);
	expect(
		await json<Id[]>(apiGet(`/api/v2/reports/${report.id}/share-links`, s.ada)),
	).toHaveLength(2);

	const { apiToken } = await signInDevice(s.ada, onlyAlpha(s));
	expect(
		await json<Id[]>(
			bearer(apiToken, `/api/v2/reports/${report.id}/share-links`),
		),
	).toHaveLength(1);
});

it("refuses a batch upsert of an entry outside the selection", async () => {
	const s = await setup();
	const batch = (token: string, projectId: string) =>
		bearer(token, "/api/v2/work-entries/batch", {
			method: "POST",
			body: JSON.stringify({
				workspaceId: s.acme.id,
				entries: [
					{
						externalId: "import-1",
						projectId,
						entryDate: "2026-12-01",
						durationMinutes: 30,
						description: "imported",
					},
				],
			}),
		});
	expect(
		(await batch((await signInDevice(s.ada)).apiToken, s.beta.id)).status,
	).toBe(201);
	const { apiToken } = await signInDevice(s.ada, onlyAlpha(s));
	expect((await batch(apiToken, s.alpha.id)).status).toBe(404);
});

it("lets an admin-scoped credential limited to a project administer its workspace", async () => {
	const s = await setup();
	const { apiToken } = await signInDevice(s.admin, {
		scopes: ["read", "write", "admin"],
		access: {
			mode: "selected",
			workspaces: [{ workspaceId: s.acme.id, projectIds: [s.alpha.id] }],
		},
	});
	const rename = await bearer(apiToken, `/api/v2/workspaces/${s.acme.id}`, {
		method: "PATCH",
		body: JSON.stringify({ name: "Acme Inc" }),
	});
	expect(rename.status).toBe(200);
	const project = await bearer(
		apiToken,
		`/api/v2/workspaces/${s.acme.id}/projects`,
		{
			method: "POST",
			body: JSON.stringify({ slug: "delta", name: "delta" }),
		},
	);
	expect(project.status).toBe(201);
	await logWork((await signInDevice(s.ada)).apiToken, s.acme.id, s.beta.id);
	const entries = await json<Array<{ projectId: string }>>(
		bearer(apiToken, `/api/v2/work-entries?workspaceId=${s.acme.id}`),
	);
	expect(entries).toEqual([]);
	// Creating a workspace needs access to everything.
	expect(
		(
			await bearer(apiToken, "/api/v2/workspaces", {
				method: "POST",
				body: JSON.stringify({ slug: "initech", name: "Initech" }),
			})
		).status,
	).toBe(403);
});

it("reaches every workspace as an instance admin only with admin", async () => {
	const s = await setup();
	// The admin owns the workspaces they created; drop them from one (the API
	// never removes an owner).
	const adminId = (
		(await (await apiGet("/api/v2/me", s.admin)).json()) as { user: Id }
	).user.id;
	await removeMember(createDb(env.DB), s.globex.id, adminId);
	const listed = async (approval?: ApproveCredentialInput) =>
		(
			await json<Id[]>(
				bearer(
					(
						await signInDevice(s.admin, approval)
					).apiToken,
					"/api/v2/workspaces",
				),
			)
		).map((w) => w.id);
	expect(await listed()).toEqual([s.acme.id]);
	expect(
		await listed({ scopes: ["read", "admin"], access: { mode: "all" } }),
	).toEqual([s.acme.id, s.globex.id]);
});

it("applies a change made in Settings to the next request", async () => {
	const s = await setup();
	const device = await signInDevice(s.ada);
	expect(
		(await bearer(device.apiToken, `/api/v2/workspaces/${s.globex.id}`)).status,
	).toBe(200);
	const put = await apiJson(
		"PUT",
		`/api/v2/ingest-tokens/${device.deviceId}/access`,
		{
			access: {
				mode: "selected",
				workspaces: [{ workspaceId: s.acme.id, projectIds: [s.alpha.id] }],
			},
		},
		s.ada,
	);
	expect(put.status).toBe(204);
	expect(
		(await bearer(device.apiToken, `/api/v2/workspaces/${s.globex.id}`)).status,
	).toBe(404);
	// Settings lists the scopes and the selection with names.
	const [row] = await json<
		Array<{ scopes: string[]; access: Record<string, unknown> }>
	>(apiGet("/api/v2/ingest-tokens", s.ada));
	expect(row).toMatchObject({
		scopes: ["read", "write"],
		access: {
			mode: "selected",
			reachesNothing: false,
			workspaces: [
				{
					workspaceId: s.acme.id,
					name: "acme",
					projects: [{ projectId: s.alpha.id, name: "alpha" }],
				},
			],
		},
	});
	// A credential cannot change it, and nothing outside reach is accepted.
	expect(
		(
			await bearer(
				device.apiToken,
				`/api/v2/ingest-tokens/${device.deviceId}/access`,
				{ method: "PUT", body: JSON.stringify({ access: { mode: "all" } }) },
			)
		).status,
	).toBe(403);
	const outsider = await signUpUser("Bob", "bob@example.com");
	const bob = await signInDevice(outsider);
	expect(
		(
			await apiJson(
				"PUT",
				`/api/v2/ingest-tokens/${bob.deviceId}/access`,
				{
					access: {
						mode: "selected",
						workspaces: [{ workspaceId: s.acme.id, projectIds: null }],
					},
				},
				outsider,
			)
		).status,
	).toBe(400);
});

it("follows membership: losing it cuts access, deleting a project drops it", async () => {
	const s = await setup();
	const { apiToken } = await signInDevice(s.ada, onlyAlpha(s));
	await apiJson(
		"DELETE",
		`/api/v2/workspaces/${s.acme.id}/members/${s.adaId}`,
		undefined,
		s.admin,
	);
	expect(
		(await bearer(apiToken, `/api/v2/workspaces/${s.acme.id}`)).status,
	).toBe(404);
	const [row] = await json<Array<{ access: { reachesNothing: boolean } }>>(
		apiGet("/api/v2/ingest-tokens", s.ada),
	);
	expect(row?.access.reachesNothing).toBe(true);

	await apiJson(
		"PATCH",
		`/api/v2/projects/${s.alpha.id}`,
		{ status: "archived" },
		s.admin,
	);
	expect(
		(
			await apiJson(
				"DELETE",
				`/api/v2/projects/${s.alpha.id}`,
				undefined,
				s.admin,
			)
		).status,
	).toBe(204);
	const rows = await createDb(env.DB).select().from(schema.deviceAccess);
	expect(rows).toEqual([]);
});

it("reads the selections of more credentials than D1 binds in one query", async () => {
	const s = await setup();
	await signInDevice(s.ada, onlyAlpha(s));
	const db = createDb(env.DB);
	const [row] = await db.select().from(schema.deviceAccess);
	const ids = [
		...Array.from({ length: 150 }, () => crypto.randomUUID()),
		row?.deviceId ?? "",
	];
	const selections = await listNamedCredentialSelections(db, "device", ids);
	expect(selections.get(row?.deviceId ?? "")).toEqual([
		expect.objectContaining({ workspaceId: s.acme.id, projectId: s.alpha.id }),
	]);
});

it("refuses an approval that reaches beyond the person", async () => {
	const s = await setup();
	const outsider = await signUpUser("Bob", "bob@example.com");
	await expect(
		signInDevice(outsider, {
			scopes: ["read"],
			access: {
				mode: "selected",
				workspaces: [{ workspaceId: s.acme.id, projectIds: null }],
			},
		}),
	).rejects.toThrow(/400/);
	// A project from another workspace is not one of the workspace's.
	await expect(
		signInDevice(s.ada, {
			scopes: ["read"],
			access: {
				mode: "selected",
				workspaces: [{ workspaceId: s.acme.id, projectIds: [s.gamma.id] }],
			},
		}),
	).rejects.toThrow(/400/);
});

it("offers the workspaces and projects the person can reach", async () => {
	const s = await setup();
	const options = await json<
		Array<{ name: string; projects: Array<{ name: string }> }>
	>(apiGet("/api/v2/me/access-options", s.ada));
	expect(options.map((w) => [w.name, w.projects.map((p) => p.name)])).toEqual([
		["acme", ["alpha", "beta"]],
		["globex", ["gamma"]],
	]);
	const { apiToken } = await signInDevice(s.ada);
	expect((await bearer(apiToken, "/api/v2/me/access-options")).status).toBe(
		403,
	);
});

it("limits an OAuth client by its grant's access, changeable in Settings", async () => {
	const s = await setup();
	const token = await issueAccessToken(s.ada, ["read"], "api", {
		mode: "selected",
		workspaces: [{ workspaceId: s.globex.id, projectIds: null }],
	});
	const listed = async () =>
		(await json<Id[]>(bearer(token, "/api/v2/workspaces"))).map((w) => w.id);
	expect(await listed()).toEqual([s.globex.id]);

	const [app] = await json<Array<{ id: string; access: { mode: string } }>>(
		apiGet("/api/v2/connected-apps", s.ada),
	);
	expect(app?.access.mode).toBe("selected");
	expect(
		(
			await apiJson(
				"PUT",
				`/api/v2/connected-apps/${app?.id}/access`,
				{ access: { mode: "all" } },
				s.ada,
			)
		).status,
	).toBe(204);
	expect(await listed()).toEqual([s.acme.id, s.globex.id]);
});
