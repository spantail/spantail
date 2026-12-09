import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { expect, it } from "vitest";

import { SpantailApiError, type SpantailClient } from "./index";
import { registerSpantailTools } from "./mcp";

function makeStub() {
	const calls: Array<{ method: string; args: unknown[] }> = [];
	const record =
		(method: string, result: unknown = []) =>
		(...args: unknown[]) => {
			calls.push({ method, args });
			return Promise.resolve(result);
		};
	const stub = {
		listWorkspaces: record("listWorkspaces", [{ id: "ws1", name: "Acme" }]),
		listProjects: record("listProjects", [{ id: "p1" }]),
		logWorkFromGithub: record("logWorkFromGithub", { entry: { id: "e2" } }),
		createWorkEntry: record("createWorkEntry", {
			id: "e1",
			entryDate: "2026-06-11",
		}),
		createWorkEntriesBatch: record("createWorkEntriesBatch", { count: 2 }),
		listWorkEntries: record("listWorkEntries", []),
		getWorkEntrySummary: record("getWorkEntrySummary", { groups: [] }),
		updateWorkEntry: record("updateWorkEntry", { id: "e1" }),
		deleteWorkEntry: record("deleteWorkEntry", undefined),
		listReportTemplates: record("listReportTemplates", [{ id: "tmpl-1" }]),
		listReports: record("listReports", [{ id: "r1" }]),
		getReport: record("getReport", {
			id: "r1",
			name: "Weekly",
			templateId: "tmpl-1",
			note: null,
			filters: {
				workspaceIds: ["ws1"],
				tags: ["infra"],
				dateRange: { from: "2026-06-08", to: "2026-06-14" },
			},
			renderedMarkdown: "# Report",
		}),
		createReport: record("createReport", { id: "r2", name: "Created" }),
		updateReport: record("updateReport", { id: "r1", version: 2 }),
		previewReport: record("previewReport", {
			content: "# Preview",
			totalMinutes: 60,
			entryCount: 1,
			projectCount: 1,
			suggestedName: "Weekly 2026-06-08",
			suggestedNote: "",
		}),
		search: record("search", { workEntries: [], reports: [] }),
		listReportRecipients: record("listReportRecipients", [
			{ id: "u2", name: "Bo", email: "bo@example.com", imageUrl: null },
		]),
		sendReport: record("sendReport", { delivered: 1 }),
		listReportSends: record("listReportSends", [{ id: "b1" }]),
		listAgentSessions: record("listAgentSessions", [{ id: "s1" }]),
		getAgentActivity: record("getAgentActivity", { rows: [], agents: [] }),
		listAiAgents: record("listAiAgents", [{ id: "agt1" }]),
		getAgentSessionSummary: record("getAgentSessionSummary", {
			groups: [],
			agents: [],
		}),
		listWorkspaceAgents: record("listWorkspaceAgents", [
			{ id: "agt1", type: "claude_code", name: "Build bot" },
		]),
		listInbox: record("listInbox", [{ id: "d1" }]),
		getInboxMessage: record("getInboxMessage", {
			id: "d1",
			scope: "received",
			batchId: "b1",
			reportContentId: "rc1",
		}),
		updateMessage: record("updateMessage", undefined),
		getReportDiscussion: record("getReportDiscussion", {
			shared: true,
			reactions: [],
			comments: [],
		}),
		addReportComment: record("addReportComment", { id: "c1" }),
		updateReportComment: record("updateReportComment", { id: "c1" }),
		deleteReportComment: record("deleteReportComment", undefined),
		setReportReaction: record("setReportReaction", []),
		setReportCommentReaction: record("setReportCommentReaction", []),
	} as unknown as SpantailClient;
	return { stub, calls };
}

async function connect(client: SpantailClient) {
	const server = new McpServer({ name: "spantail-test", version: "0.0.0" });
	registerSpantailTools(server, client);
	const mcpClient = new Client({ name: "test-client", version: "0.0.0" });
	const [clientTransport, serverTransport] =
		InMemoryTransport.createLinkedPair();
	await Promise.all([
		server.connect(serverTransport),
		mcpClient.connect(clientTransport),
	]);
	return mcpClient;
}

it("exposes the thirty-two spantail tools", async () => {
	const { stub } = makeStub();
	const client = await connect(stub);

	const { tools } = await client.listTools();
	expect(tools.map((tool) => tool.name).sort()).toEqual([
		"add_report_comment",
		"add_report_reaction",
		"create_report",
		"delete_entry",
		"delete_report_comment",
		"get_agent_activity",
		"get_agent_session_summary",
		"get_message",
		"get_report",
		"get_report_discussion",
		"get_work_entry_summary",
		"list_agent_sessions",
		"list_agents",
		"list_entries",
		"list_messages",
		"list_projects",
		"list_report_recipients",
		"list_report_sends",
		"list_report_templates",
		"list_reports",
		"list_workspaces",
		"log_work",
		"log_work_batch",
		"log_work_github",
		"preview_report",
		"remove_report_reaction",
		"search",
		"send_report",
		"set_message_flags",
		"set_message_read",
		"update_entry",
		"update_report",
		"update_report_comment",
	]);
});

it("routes log_work_batch to the api client and validates entries", async () => {
	const { stub, calls } = makeStub();
	const client = await connect(stub);

	const entries = [
		{
			projectId: "p1",
			entryDate: "2026-06-01",
			durationMinutes: 30,
			description: "migrated a",
			externalId: "legacy-1",
		},
		{
			projectId: "p1",
			entryDate: "2026-06-02",
			durationMinutes: 45,
			description: "migrated b",
		},
	];
	const result = await client.callTool({
		name: "log_work_batch",
		arguments: { workspaceId: "ws1", entries },
	});

	expect(calls.at(-1)?.method).toBe("createWorkEntriesBatch");
	expect(calls.at(-1)?.args[0]).toMatchObject({
		workspaceId: "ws1",
		entries: [
			expect.objectContaining({ externalId: "legacy-1" }),
			expect.objectContaining({ description: "migrated b" }),
		],
	});
	const content = result.content as Array<{ type: string; text: string }>;
	expect(JSON.parse(content[0]?.text ?? "")).toEqual({ count: 2 });
	expect(result.isError).toBeFalsy();

	// entryDate is required per entry — the tool schema rejects it up front.
	const invalid = await client.callTool({
		name: "log_work_batch",
		arguments: {
			workspaceId: "ws1",
			entries: [{ projectId: "p1", durationMinutes: 30, description: "x" }],
		},
	});
	expect(invalid.isError).toBe(true);
});

it("routes get_report to the api client", async () => {
	const { stub, calls } = makeStub();
	const client = await connect(stub);

	const result = await client.callTool({
		name: "get_report",
		arguments: { id: "r1" },
	});

	expect(calls.at(-1)?.method).toBe("getReport");
	expect(calls.at(-1)?.args[0]).toBe("r1");
	const content = result.content as Array<{ type: string; text: string }>;
	expect(JSON.parse(content[0]?.text ?? "")).toMatchObject({
		renderedMarkdown: "# Report",
	});
});

it("routes tool calls to the api client and returns json text", async () => {
	const { stub, calls } = makeStub();
	const client = await connect(stub);

	const result = await client.callTool({
		name: "log_work",
		arguments: {
			workspaceId: "ws1",
			projectId: "p1",
			durationMinutes: 30,
			description: "via mcp",
		},
	});

	expect(calls.at(-1)?.method).toBe("createWorkEntry");
	expect(calls.at(-1)?.args[0]).toMatchObject({
		workspaceId: "ws1",
		durationMinutes: 30,
	});
	const content = result.content as Array<{ type: string; text: string }>;
	expect(JSON.parse(content[0]?.text ?? "")).toMatchObject({ id: "e1" });
	expect(result.isError).toBeFalsy();
});

it("passes the sessions and issues to link when logging work", async () => {
	const { stub, calls } = makeStub();
	const client = await connect(stub);

	await client.callTool({
		name: "log_work",
		arguments: {
			workspaceId: "ws1",
			projectId: "p1",
			durationMinutes: 30,
			description: "via mcp",
			agentSessionIds: ["s1", "s2"],
		},
	});
	expect(calls.at(-1)?.args[0]).toMatchObject({
		agentSessionIds: ["s1", "s2"],
	});

	await client.callTool({
		name: "log_work_github",
		arguments: {
			remotes: ["git@github.com:acme/app.git"],
			issueNumber: 5,
			args: "2h",
			githubRefs: [{ repo: "acme/other", number: 9 }],
			agentSessionIds: ["s1"],
		},
	});
	expect(calls.at(-1)?.method).toBe("logWorkFromGithub");
	expect(calls.at(-1)?.args[0]).toMatchObject({
		issueNumber: 5,
		githubRefs: [{ repo: "acme/other", number: 9 }],
		agentSessionIds: ["s1"],
	});
});

it("replaces an entry's issues and sessions on update_entry", async () => {
	const { stub, calls } = makeStub();
	const client = await connect(stub);

	await client.callTool({
		name: "update_entry",
		arguments: {
			id: "e1",
			githubRefs: [{ repo: "acme/app", number: 7 }],
			agentSessionIds: [],
		},
	});
	expect(calls.at(-1)?.method).toBe("updateWorkEntry");
	expect(calls.at(-1)?.args).toEqual([
		"e1",
		{ githubRefs: [{ repo: "acme/app", number: 7 }], agentSessionIds: [] },
	]);
});

it("maps api errors to tool errors", async () => {
	const { stub } = makeStub();
	(stub as { listProjects: unknown }).listProjects = () =>
		Promise.reject(
			new SpantailApiError(403, "insufficient_scope", "needs read"),
		);
	const client = await connect(stub);

	const result = await client.callTool({
		name: "list_projects",
		arguments: { workspaceId: "ws1" },
	});

	expect(result.isError).toBe(true);
	const content = result.content as Array<{ type: string; text: string }>;
	expect(content[0]?.text).toContain("insufficient_scope");
});

it("deletes an entry and reports the id", async () => {
	const { stub, calls } = makeStub();
	const client = await connect(stub);

	const result = await client.callTool({
		name: "delete_entry",
		arguments: { id: "e1" },
	});

	expect(calls.at(-1)).toEqual({ method: "deleteWorkEntry", args: ["e1"] });
	const content = result.content as Array<{ type: string; text: string }>;
	expect(JSON.parse(content[0]?.text ?? "")).toEqual({ deleted: "e1" });
});

it("creates a report adopting the suggested name", async () => {
	const { stub, calls } = makeStub();
	const client = await connect(stub);

	const result = await client.callTool({
		name: "create_report",
		arguments: {
			templateId: "tmpl-1",
			workspaceId: "ws1",
			dateRangePreset: "last_week",
			tags: ["infra"],
		},
	});

	expect(result.isError).toBeFalsy();
	expect(calls.map((call) => call.method)).toEqual([
		"previewReport",
		"createReport",
	]);
	expect(calls.at(-1)?.args[0]).toEqual({
		name: "Weekly 2026-06-08",
		templateId: "tmpl-1",
		filters: {
			workspaceIds: ["ws1"],
			projectIds: undefined,
			userIds: undefined,
			tags: ["infra"],
			dateRange: "last_week",
		},
		note: undefined,
	});
});

it("creates a report with an explicit name and note without previewing", async () => {
	const { stub, calls } = makeStub();
	const client = await connect(stub);

	await client.callTool({
		name: "create_report",
		arguments: {
			templateId: "tmpl-1",
			name: "June",
			note: "hand-written",
			from: "2026-06-01",
			to: "2026-06-30",
		},
	});

	expect(calls.map((call) => call.method)).toEqual(["createReport"]);
	expect(calls.at(-1)?.args[0]).toMatchObject({
		name: "June",
		note: "hand-written",
		filters: {
			workspaceIds: [],
			dateRange: { from: "2026-06-01", to: "2026-06-30" },
		},
	});
});

it("adopts the suggested note even when the name is explicit", async () => {
	const { stub, calls } = makeStub();
	(stub as { previewReport: unknown }).previewReport = () =>
		Promise.resolve({
			content: "# Preview",
			totalMinutes: 60,
			entryCount: 1,
			projectCount: 1,
			suggestedName: "Weekly 2026-06-08",
			suggestedNote: "Covers the week",
		});
	const client = await connect(stub);

	await client.callTool({
		name: "create_report",
		arguments: { templateId: "tmpl-1", name: "June", dateRangePreset: "today" },
	});

	expect(calls.at(-1)?.args[0]).toMatchObject({
		name: "June",
		note: "Covers the week",
	});
});

it("falls back to the template name when nothing is suggested", async () => {
	const { stub, calls } = makeStub();
	(stub as { previewReport: unknown }).previewReport = () =>
		Promise.resolve({
			content: "# Preview",
			totalMinutes: 0,
			entryCount: 0,
			projectCount: 0,
			suggestedName: "",
			suggestedNote: "",
		});
	(stub as { listReportTemplates: unknown }).listReportTemplates = () =>
		Promise.resolve([{ id: "tmpl-1", name: "Weekly" }]);
	const client = await connect(stub);

	const result = await client.callTool({
		name: "create_report",
		arguments: { templateId: "tmpl-1", dateRangePreset: "today" },
	});

	expect(result.isError).toBeFalsy();
	expect(calls.at(-1)?.args[0]).toMatchObject({ name: "Weekly" });
});

it("rejects a report scope without a period", async () => {
	const { stub, calls } = makeStub();
	const client = await connect(stub);

	const result = await client.callTool({
		name: "create_report",
		arguments: { templateId: "tmpl-1" },
	});

	expect(result.isError).toBe(true);
	const content = result.content as Array<{ type: string; text: string }>;
	expect(content[0]?.text).toContain("dateRangePreset or from and to");
	expect(calls.length).toBe(0);
});

it("previews a report without saving", async () => {
	const { stub, calls } = makeStub();
	const client = await connect(stub);

	const result = await client.callTool({
		name: "preview_report",
		arguments: { templateId: "tmpl-1", dateRangePreset: "today" },
	});

	expect(calls.map((call) => call.method)).toEqual(["previewReport"]);
	const content = result.content as Array<{ type: string; text: string }>;
	expect(JSON.parse(content[0]?.text ?? "")).toMatchObject({
		content: "# Preview",
		suggestedName: "Weekly 2026-06-08",
	});
});

it("updates a report by merging over the current one", async () => {
	const { stub, calls } = makeStub();
	const client = await connect(stub);

	await client.callTool({
		name: "update_report",
		arguments: { id: "r1", dateRangePreset: "this_month" },
	});

	expect(calls.map((call) => call.method)).toEqual([
		"getReport",
		"updateReport",
	]);
	expect(calls.at(-1)?.args).toEqual([
		"r1",
		{
			name: "Weekly",
			templateId: "tmpl-1",
			filters: {
				workspaceIds: ["ws1"],
				projectIds: undefined,
				userIds: undefined,
				tags: ["infra"],
				dateRange: "this_month",
			},
			note: undefined,
		},
	]);
});

it("drops an inherited project filter when the workspace changes", async () => {
	const { stub, calls } = makeStub();
	(stub as { getReport: unknown }).getReport = () =>
		Promise.resolve({
			id: "r1",
			name: "Weekly",
			templateId: "tmpl-1",
			note: null,
			filters: {
				workspaceIds: ["ws1"],
				projectIds: ["p1"],
				dateRange: { from: "2026-06-08", to: "2026-06-14" },
			},
		});
	const client = await connect(stub);

	await client.callTool({
		name: "update_report",
		arguments: { id: "r1", workspaceId: "ws2" },
	});

	expect(calls.at(-1)?.args[1]).toMatchObject({
		filters: { workspaceIds: ["ws2"], projectIds: undefined },
	});
});

it("switches a report to instance scope with allWorkspaces", async () => {
	const { stub, calls } = makeStub();
	(stub as { getReport: unknown }).getReport = () =>
		Promise.resolve({
			id: "r1",
			name: "Weekly",
			templateId: "tmpl-1",
			note: null,
			filters: {
				workspaceIds: ["ws1"],
				projectIds: ["p1"],
				dateRange: { from: "2026-06-08", to: "2026-06-14" },
			},
		});
	const client = await connect(stub);

	await client.callTool({
		name: "update_report",
		arguments: { id: "r1", allWorkspaces: true },
	});

	expect(calls.at(-1)?.args[1]).toMatchObject({
		filters: { workspaceIds: [], projectIds: undefined },
	});

	const conflict = await client.callTool({
		name: "update_report",
		arguments: { id: "r1", allWorkspaces: true, workspaceId: "ws2" },
	});
	expect(conflict.isError).toBe(true);
});

it("clears report filters with empty arrays", async () => {
	const { stub, calls } = makeStub();
	const client = await connect(stub);

	await client.callTool({
		name: "update_report",
		arguments: { id: "r1", tags: [] },
	});

	expect(calls.at(-1)?.args[1]).toMatchObject({
		filters: { tags: [], dateRange: { from: "2026-06-08", to: "2026-06-14" } },
	});
});

it("routes the report send tools to the api client", async () => {
	const { stub, calls } = makeStub();
	const client = await connect(stub);

	const recipients = await client.callTool({
		name: "list_report_recipients",
		arguments: { id: "r1" },
	});
	expect(calls.at(-1)).toEqual({
		method: "listReportRecipients",
		args: ["r1"],
	});
	const recipientsContent = recipients.content as Array<{
		type: string;
		text: string;
	}>;
	expect(JSON.parse(recipientsContent[0]?.text ?? "")).toMatchObject([
		{ id: "u2", name: "Bo" },
	]);

	const sent = await client.callTool({
		name: "send_report",
		arguments: {
			id: "r1",
			recipientUserIds: ["u2"],
			sendToSelf: true,
			message: "FYI",
		},
	});
	expect(sent.isError).toBeFalsy();
	expect(calls.at(-1)).toEqual({
		method: "sendReport",
		args: [
			"r1",
			{ recipientUserIds: ["u2"], sendToSelf: true, message: "FYI" },
		],
	});
	const sentContent = sent.content as Array<{ type: string; text: string }>;
	expect(JSON.parse(sentContent[0]?.text ?? "")).toEqual({ delivered: 1 });

	// Omitted fields default like the REST schema so the server decides.
	await client.callTool({
		name: "send_report",
		arguments: { id: "r1", sendToSelf: true },
	});
	expect(calls.at(-1)?.args[1]).toEqual({
		recipientUserIds: [],
		sendToSelf: true,
		message: undefined,
	});

	await client.callTool({ name: "list_report_sends", arguments: { id: "r1" } });
	expect(calls.at(-1)).toEqual({ method: "listReportSends", args: ["r1"] });
});

it("surfaces a rejected send as a tool error", async () => {
	const { stub } = makeStub();
	(stub as { sendReport: unknown }).sendReport = () =>
		Promise.reject(
			new SpantailApiError(
				400,
				"bad_request",
				"Select at least one recipient or send to yourself",
			),
		);
	const client = await connect(stub);

	const result = await client.callTool({
		name: "send_report",
		arguments: { id: "r1" },
	});

	expect(result.isError).toBe(true);
	const content = result.content as Array<{ type: string; text: string }>;
	expect(content[0]?.text).toBe(
		"API error 400 (bad_request): Select at least one recipient or send to yourself",
	);
});

it("routes the message tools to the api client", async () => {
	const { stub, calls } = makeStub();
	const client = await connect(stub);

	await client.callTool({ name: "list_messages", arguments: {} });
	expect(calls.at(-1)).toEqual({
		method: "listInbox",
		args: [undefined, { limit: undefined, offset: undefined }],
	});
	await client.callTool({
		name: "list_messages",
		arguments: { folder: "archive", limit: 5, offset: 10 },
	});
	expect(calls.at(-1)).toEqual({
		method: "listInbox",
		args: ["archive", { limit: 5, offset: 10 }],
	});

	await client.callTool({ name: "get_message", arguments: { id: "d1" } });
	expect(calls.at(-1)).toEqual({ method: "getInboxMessage", args: ["d1"] });

	await client.callTool({
		name: "set_message_read",
		arguments: { id: "d1", read: true },
	});
	expect(calls.at(-1)).toEqual({
		method: "updateMessage",
		args: ["d1", { read: true }],
	});
	await client.callTool({
		name: "set_message_read",
		arguments: { id: "d1", read: false },
	});
	expect(calls.at(-1)).toEqual({
		method: "updateMessage",
		args: ["d1", { read: false }],
	});

	const unknownFolder = await client.callTool({
		name: "list_messages",
		arguments: { folder: "spam" },
	});
	expect(unknownFolder.isError).toBe(true);
});

it("routes set_message_flags to the received or sent flag target", async () => {
	const { stub, calls } = makeStub();
	const client = await connect(stub);

	await client.callTool({
		name: "set_message_flags",
		arguments: { id: "d1", archived: true },
	});
	expect(calls.at(-1)).toEqual({
		method: "updateMessage",
		args: [
			"d1",
			{
				scope: "received",
				starred: undefined,
				archived: true,
				trashed: undefined,
			},
		],
	});

	// A sent message is addressed by its batch id. No read call is made, so
	// a write-only token can flag.
	await client.callTool({
		name: "set_message_flags",
		arguments: { id: "b9", scope: "sent", starred: true },
	});
	expect(calls.at(-1)?.args).toMatchObject([
		"b9",
		{ scope: "sent", starred: true },
	]);
	expect(calls.some((call) => call.method === "getInboxMessage")).toBe(false);
});

it("routes the discussion tools to the api client", async () => {
	const { stub, calls } = makeStub();
	const client = await connect(stub);

	await client.callTool({
		name: "get_report_discussion",
		arguments: { reportContentId: "rc1" },
	});
	expect(calls.at(-1)).toEqual({
		method: "getReportDiscussion",
		args: ["rc1"],
	});

	await client.callTool({
		name: "add_report_comment",
		arguments: { reportContentId: "rc1", body: "Nice work" },
	});
	expect(calls.at(-1)).toEqual({
		method: "addReportComment",
		args: ["rc1", "Nice work"],
	});

	await client.callTool({
		name: "update_report_comment",
		arguments: { reportContentId: "rc1", commentId: "c1", body: "Edited" },
	});
	expect(calls.at(-1)).toEqual({
		method: "updateReportComment",
		args: ["rc1", "c1", "Edited"],
	});

	const deleted = await client.callTool({
		name: "delete_report_comment",
		arguments: { reportContentId: "rc1", commentId: "c1" },
	});
	expect(calls.at(-1)).toEqual({
		method: "deleteReportComment",
		args: ["rc1", "c1"],
	});
	const deletedContent = deleted.content as Array<{ text: string }>;
	expect(JSON.parse(deletedContent[0]?.text ?? "")).toEqual({
		deleted: "c1",
	});
});

it("routes reactions with an explicit add or remove", async () => {
	const { stub, calls } = makeStub();
	const client = await connect(stub);

	await client.callTool({
		name: "add_report_reaction",
		arguments: { reportContentId: "rc1", emoji: "+1" },
	});
	expect(calls.at(-1)).toEqual({
		method: "setReportReaction",
		args: ["rc1", "+1", true],
	});
	await client.callTool({
		name: "remove_report_reaction",
		arguments: { reportContentId: "rc1", emoji: "+1" },
	});
	expect(calls.at(-1)).toEqual({
		method: "setReportReaction",
		args: ["rc1", "+1", false],
	});
	await client.callTool({
		name: "add_report_reaction",
		arguments: { reportContentId: "rc1", emoji: "heart", commentId: "c1" },
	});
	expect(calls.at(-1)).toEqual({
		method: "setReportCommentReaction",
		args: ["rc1", "c1", "heart", true],
	});
	await client.callTool({
		name: "remove_report_reaction",
		arguments: { reportContentId: "rc1", emoji: "heart", commentId: "c1" },
	});
	expect(calls.at(-1)).toEqual({
		method: "setReportCommentReaction",
		args: ["rc1", "c1", "heart", false],
	});

	// Glyphs and unknown keys are rejected before reaching the API.
	const glyph = await client.callTool({
		name: "add_report_reaction",
		arguments: { reportContentId: "rc1", emoji: "👍" },
	});
	expect(glyph.isError).toBe(true);
	expect(calls).toHaveLength(4);
});

it("routes search to the api client", async () => {
	const { stub, calls } = makeStub();
	const client = await connect(stub);

	await client.callTool({ name: "search", arguments: { q: "build" } });

	expect(calls.at(-1)).toEqual({ method: "search", args: ["build"] });
});

it("routes the agent read tools to the api client", async () => {
	const { stub, calls } = makeStub();
	const client = await connect(stub);

	await client.callTool({
		name: "list_agent_sessions",
		arguments: {
			workspaceId: "ws1",
			agentId: "agt1",
			product: "codex",
			botName: "nightly",
			from: "2026-06-01",
			limit: 10,
		},
	});
	expect(calls.at(-1)?.method).toBe("listAgentSessions");
	expect(calls.at(-1)?.args[0]).toEqual({
		workspaceId: "ws1",
		agentId: "agt1",
		product: "codex",
		botName: "nightly",
		from: "2026-06-01",
		limit: 10,
	});

	// Other: the caller's own sessions that belong to no workspace.
	await client.callTool({
		name: "list_agent_sessions",
		arguments: { other: true },
	});
	expect(calls.at(-1)?.args[0]).toEqual({ destination: "other" });

	await client.callTool({
		name: "get_agent_activity",
		arguments: { from: "2026-06-01", to: "2026-06-30" },
	});
	expect(calls.at(-1)?.method).toBe("getAgentActivity");
	expect(calls.at(-1)?.args[0]).toEqual({
		from: "2026-06-01",
		to: "2026-06-30",
	});

	const agents = await client.callTool({ name: "list_agents", arguments: {} });
	expect(calls.at(-1)?.method).toBe("listAiAgents");
	expect(agents.isError).toBeFalsy();
});

it("summarizes sessions grouped by the keys asked for", async () => {
	const { stub, calls } = makeStub();
	const client = await connect(stub);

	await client.callTool({
		name: "get_agent_session_summary",
		arguments: { other: true, from: "2026-06-01", groupBy: ["date", "agent"] },
	});
	expect(calls.at(-1)?.method).toBe("getAgentSessionSummary");
	expect(calls.at(-1)?.args[0]).toEqual({
		destination: "other",
		from: "2026-06-01",
		groupBy: ["date", "agent"],
	});

	await client.callTool({
		name: "get_agent_session_summary",
		arguments: { mine: true },
	});
	expect(calls.at(-1)?.args[0]).toEqual({ scope: "mine" });

	const bad = await client.callTool({
		name: "get_agent_session_summary",
		arguments: { mine: true, groupBy: ["team"] },
	});
	expect(bad.isError).toBe(true);
});

it("summarizes work entries grouped by the keys asked for", async () => {
	const { stub, calls } = makeStub();
	const client = await connect(stub);

	await client.callTool({
		name: "get_work_entry_summary",
		arguments: { workspaceId: "ws-1", groupBy: ["date", "project"] },
	});
	expect(calls.at(-1)?.method).toBe("getWorkEntrySummary");
	expect(calls.at(-1)?.args[0]).toEqual({
		workspaceId: "ws-1",
		groupBy: ["date", "project"],
	});

	const bad = await client.callTool({
		name: "get_work_entry_summary",
		arguments: { workspaceId: "ws-1", groupBy: ["agent"] },
	});
	expect(bad.isError).toBe(true);
});

it("requires a date window for get_agent_activity", async () => {
	const { stub, calls } = makeStub();
	const client = await connect(stub);

	const result = await client.callTool({
		name: "get_agent_activity",
		arguments: { from: "2026-06-01" },
	});

	expect(result.isError).toBe(true);
	expect(calls.some((call) => call.method === "getAgentActivity")).toBe(false);
});

it("rejects invalid tool input", async () => {
	const { stub, calls } = makeStub();
	const client = await connect(stub);

	const result = await client.callTool({
		name: "log_work",
		arguments: {
			workspaceId: "ws1",
			projectId: "p1",
			durationMinutes: -5,
			description: "x",
		},
	});

	expect(result.isError).toBe(true);
	expect(calls.some((call) => call.method === "createWorkEntry")).toBe(false);
});
