import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { type AgentSessionBatch, normalizeRepositoryUrl } from "#core";
import { createDb, ingestAgentSessionBatch, schema } from "#db";

import { appFetch, issueIngestToken, signUpUser } from "../../../test/helpers";

// Where a user's agent session goes (docs/data-model.md, Destination).

const db = () => createDb(env.DB);

async function connect(name: string) {
	const cookie = await signUpUser(name, `${name}@example.com`);
	const { token, tokenId, user } = await issueIngestToken(cookie);
	return { token, ingestTokenId: tokenId, userId: user.id };
}

async function workspace(
	slug: string,
	members: string[],
	opts: { archived?: boolean } = {},
) {
	const id = crypto.randomUUID();
	const projectId = crypto.randomUUID();
	await db()
		.insert(schema.workspaces)
		.values({
			id,
			slug,
			name: slug,
			archivedAt: opts.archived ? new Date() : null,
		});
	await db()
		.insert(schema.projects)
		.values({ id: projectId, workspaceId: id, slug: "app", name: "App" });
	for (const userId of members) {
		await db()
			.insert(schema.workspaceMembers)
			.values({ workspaceId: id, userId, role: "member" });
	}
	return { workspaceId: id, projectId };
}

async function mapRepo(
	fullName: string,
	target: { workspaceId: string; projectId: string },
) {
	await db()
		.insert(schema.githubRepoMappings)
		.values({
			id: crypto.randomUUID(),
			repoFullName: fullName,
			source: "manual",
			...target,
		});
}

function batch(
	sessionId: string,
	repositoryUrl: string | null,
	requestId = "req_1",
): AgentSessionBatch {
	return {
		product: "claude_code",
		productSessionId: sessionId,
		startedAt: new Date("2026-12-04T02:40:00Z"),
		endedAt: new Date("2026-12-04T02:41:00Z"),
		repositoryUrl: repositoryUrl && normalizeRepositoryUrl(repositoryUrl),
		providerAccount: null,
		events: [
			{
				requestId,
				timestamp: new Date("2026-12-04T02:41:00Z"),
				model: "claude-opus-5-5",
				inputTokens: 1,
				outputTokens: 1,
				cacheReadTokens: 0,
				cacheCreationTokens: 0,
				reasoningOutputTokens: null,
				effort: null,
				serviceTier: null,
				speed: null,
				subagentId: null,
				durationMs: null,
				timeToFirstChunkMs: null,
				attributes: null,
			},
		],
		agentTime: [],
	};
}

async function session(id: string) {
	const row = (await db().select().from(schema.agentSessions).all()).find(
		(s) => s.id === id,
	);
	const events = (
		await db().select().from(schema.agentSessionEvents).all()
	).filter((e) => e.agentSessionId === id);
	return {
		workspaceId: row?.workspaceId,
		projectId: row?.projectId,
		destinationSource: row?.destinationSource,
		eventWorkspaceIds: events.map((e) => e.workspaceId),
	};
}

const unclassified = (events: number) => ({
	workspaceId: null,
	projectId: null,
	destinationSource: null,
	eventWorkspaceIds: Array(events).fill(null),
});

it("places an OTLP session by the repository mapping", async () => {
	const ada = await connect("ada");
	const acme = await workspace("acme", [ada.userId]);
	await mapRepo("acme/app", acme);
	const attributes = [
		["session.id", "s1"],
		// Normalized before matching: userinfo, `.git`, and case in the host.
		["vcs.repository.url.full", "https://ada:secret@GitHub.com/Acme/App.git"],
		["model", "claude-opus-5-5"],
		["request_id", "req_1"],
	].map(([key, value]) => ({ key, value: { stringValue: value } }));
	const res = await appFetch("/api/otlp/v1/logs", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			authorization: `Bearer ${ada.token}`,
		},
		body: JSON.stringify({
			resourceLogs: [
				{
					resource: {
						attributes: [
							{ key: "service.name", value: { stringValue: "claude-code" } },
						],
					},
					scopeLogs: [
						{
							logRecords: [
								{
									timeUnixNano: `${Date.parse("2026-12-04T02:41:00Z")}000000`,
									body: { stringValue: "claude_code.api_request" },
									attributes,
								},
							],
						},
					],
				},
			],
		}),
	});
	expect(res.status).toBe(200);
	const [row] = await db().select().from(schema.agentSessions).all();
	expect(row?.repositoryUrl).toBe("https://github.com/Acme/App");
	expect(await session(row?.id ?? "")).toEqual({
		...acme,
		destinationSource: "mapping",
		eventWorkspaceIds: [acme.workspaceId],
	});
});

it("keeps a session unclassified when the user may not be placed there", async () => {
	const ada = await connect("ada");
	const bob = await connect("bob");
	await mapRepo("acme/app", await workspace("acme", [bob.userId]));
	await mapRepo(
		"acme/old",
		await workspace("old", [ada.userId], { archived: true }),
	);
	const input = (b: AgentSessionBatch) => ({ ...ada, batch: b });

	// Mapped to a workspace ada is not a member of.
	const notMember = await ingestAgentSessionBatch(
		db(),
		input(batch("s1", "https://github.com/acme/app")),
	);
	// Mapped to an archived workspace: kept, not rejected.
	const archived = await ingestAgentSessionBatch(
		db(),
		input(batch("s2", "https://github.com/acme/old")),
	);
	// Not mapped, not on GitHub, and outside any repository.
	const unmapped = await ingestAgentSessionBatch(
		db(),
		input(batch("s3", "https://github.com/acme/other")),
	);
	const elsewhere = await ingestAgentSessionBatch(
		db(),
		input(batch("s4", "https://gitlab.com/acme/app")),
	);
	const none = await ingestAgentSessionBatch(db(), input(batch("s5", null)));

	for (const id of [notMember, archived, unmapped, elsewhere, none]) {
		expect(await session(id)).toEqual(unclassified(1));
	}
});

it("resolves again when the repository URL first arrives", async () => {
	const ada = await connect("ada");
	const acme = await workspace("acme", [ada.userId]);
	await mapRepo("acme/app", acme);

	const id = await ingestAgentSessionBatch(db(), {
		...ada,
		batch: batch("s1", null),
	});
	expect(await session(id)).toEqual(unclassified(1));

	await ingestAgentSessionBatch(db(), {
		...ada,
		batch: batch("s1", "https://github.com/acme/app", "req_2"),
	});
	expect(await session(id)).toEqual({
		...acme,
		destinationSource: "mapping",
		eventWorkspaceIds: [acme.workspaceId, acme.workspaceId],
	});
});

it("applies a mapping change to future sessions only", async () => {
	const ada = await connect("ada");
	const acme = await workspace("acme", [ada.userId]);
	const id = await ingestAgentSessionBatch(db(), {
		...ada,
		batch: batch("s1", "https://github.com/acme/app"),
	});
	await mapRepo("acme/app", acme);

	// A re-sent or backfilled batch of the existing session does not move it.
	await ingestAgentSessionBatch(db(), {
		...ada,
		batch: batch("s1", "https://github.com/acme/app", "req_2"),
	});
	expect(await session(id)).toEqual(unclassified(2));

	const next = await ingestAgentSessionBatch(db(), {
		...ada,
		batch: batch("s2", "https://github.com/acme/app"),
	});
	expect((await session(next)).workspaceId).toBe(acme.workspaceId);
});

it("lets an explicit destination win over the mapping", async () => {
	const ada = await connect("ada");
	const acme = await workspace("acme", [ada.userId]);
	const side = await workspace("side", [ada.userId]);
	await mapRepo("acme/app", acme);
	const repo = "https://github.com/acme/app";

	const id = await ingestAgentSessionBatch(db(), {
		...ada,
		batch: batch("s1", repo),
	});
	expect((await session(id)).workspaceId).toBe(acme.workspaceId);

	// Arriving later (from a hook), it moves a mapping-placed session.
	await ingestAgentSessionBatch(db(), {
		...ada,
		batch: batch("s1", repo, "req_2"),
		explicit: { workspaceId: side.workspaceId },
	});
	expect(await session(id)).toEqual({
		workspaceId: side.workspaceId,
		projectId: null,
		destinationSource: "explicit",
		eventWorkspaceIds: [side.workspaceId, side.workspaceId],
	});

	const withProject = await ingestAgentSessionBatch(db(), {
		...ada,
		batch: batch("s2", repo),
		explicit: side,
	});
	expect(await session(withProject)).toEqual({
		...side,
		destinationSource: "explicit",
		eventWorkspaceIds: [side.workspaceId],
	});
});

it("keeps a session with an unusable explicit destination unclassified", async () => {
	const ada = await connect("ada");
	const bob = await connect("bob");
	const acme = await workspace("acme", [ada.userId]);
	const theirs = await workspace("theirs", [bob.userId]);
	await mapRepo("acme/app", acme);
	const repo = "https://github.com/acme/app";
	const decided = {
		...unclassified(1),
		destinationSource: "explicit",
	};

	// A workspace ada is not a member of: the mapping is not consulted.
	const notMember = await ingestAgentSessionBatch(db(), {
		...ada,
		batch: batch("s1", repo),
		explicit: { workspaceId: theirs.workspaceId },
	});
	expect(await session(notMember)).toEqual(decided);

	// A project of another workspace.
	const foreignProject = await ingestAgentSessionBatch(db(), {
		...ada,
		batch: batch("s2", repo),
		explicit: { workspaceId: acme.workspaceId, projectId: theirs.projectId },
	});
	expect(await session(foreignProject)).toEqual(decided);
});

it("never moves a session its user assigned", async () => {
	const ada = await connect("ada");
	const acme = await workspace("acme", [ada.userId]);
	const side = await workspace("side", [ada.userId]);
	await mapRepo("acme/app", acme);

	const id = await ingestAgentSessionBatch(db(), {
		...ada,
		batch: batch("s1", null),
	});
	// The user assigns it (the assignment itself is a separate route).
	await env.DB.prepare(
		"update agent_sessions set workspace_id = ?, project_id = ?, destination_source = 'assigned' where id = ?",
	)
		.bind(side.workspaceId, side.projectId, id)
		.run();

	await ingestAgentSessionBatch(db(), {
		...ada,
		batch: batch("s1", "https://github.com/acme/app", "req_2"),
	});
	await ingestAgentSessionBatch(db(), {
		...ada,
		batch: batch("s1", null, "req_3"),
		explicit: { workspaceId: acme.workspaceId },
	});
	const row = await session(id);
	expect(row).toMatchObject({ ...side, destinationSource: "assigned" });
});

it("records nothing more for a session whose workspace is archived", async () => {
	const ada = await connect("ada");
	const acme = await workspace("acme", [ada.userId]);
	await mapRepo("acme/app", acme);
	const id = await ingestAgentSessionBatch(db(), {
		...ada,
		batch: batch("s1", "https://github.com/acme/app"),
	});
	await env.DB.prepare("update workspaces set archived_at = ? where id = ?")
		.bind(Date.now(), acme.workspaceId)
		.run();

	const later = {
		...batch("s1", null, "req_2"),
		endedAt: new Date("2026-12-04T03:00:00Z"),
	};
	expect(await ingestAgentSessionBatch(db(), { ...ada, batch: later })).toBe(
		id,
	);
	const row = (await db().select().from(schema.agentSessions).all())[0];
	expect(row?.endedAt).toEqual(new Date("2026-12-04T02:41:00Z"));
	expect(await session(id)).toEqual({
		...acme,
		destinationSource: "mapping",
		eventWorkspaceIds: [acme.workspaceId],
	});
});
