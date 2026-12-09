import { expect, it } from "vitest";

import {
	apiGet,
	apiJson,
	appFetch,
	defaultTemplateId,
	signUpUser,
} from "../../test/helpers";

const MCP_HEADERS = {
	"content-type": "application/json",
	accept: "application/json, text/event-stream",
	"mcp-protocol-version": "2025-11-25",
};

async function setup() {
	const cookie = await signUpUser("Admin", "admin@example.com");
	const ws = (await (
		await apiJson(
			"POST",
			"/api/v2/workspaces",
			{ slug: "acme", name: "Acme" },
			cookie,
		)
	).json()) as { id: string };
	const project = (await (
		await apiJson(
			"POST",
			`/api/v2/workspaces/${ws.id}/projects`,
			{ slug: "spantail", name: "Spantail" },
			cookie,
		)
	).json()) as { id: string };
	const token = (
		(await (
			await apiJson(
				"POST",
				"/api/v2/tokens",
				{ name: "mcp", scopes: ["read", "write"] },
				cookie,
			)
		).json()) as { token: string }
	).token;
	return { cookie, ws, project, token };
}

function rpc(token: string, body: unknown) {
	return appFetch("/mcp", {
		method: "POST",
		headers: { ...MCP_HEADERS, authorization: `Bearer ${token}` },
		body: JSON.stringify(body),
	});
}

async function rpcResult<T>(res: Response): Promise<T> {
	expect(res.status).toBe(200);
	const payload = (await res.json()) as { result?: T; error?: unknown };
	expect(payload.error).toBeUndefined();
	if (payload.result === undefined) throw new Error("missing JSON-RPC result");
	return payload.result;
}

it("rejects unauthenticated mcp requests with a 401 challenge", async () => {
	const anon = await appFetch("/mcp", {
		method: "POST",
		headers: MCP_HEADERS,
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method: "initialize",
			params: {},
		}),
	});
	expect(anon.status).toBe(401);
	expect(anon.headers.get("www-authenticate")).toContain("Bearer");

	const badToken = await appFetch("/mcp", {
		method: "POST",
		headers: {
			...MCP_HEADERS,
			authorization:
				"Bearer spantail_pat_invalidinvalidinvalidinvalidinvalidinv",
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method: "initialize",
			params: {},
		}),
	});
	expect(badToken.status).toBe(401);
});

it("rejects an mcp token whose owner has been disabled", async () => {
	const admin = await signUpUser("Admin", "admin@example.com");
	// A second user with their own PAT, who is then disabled instance-wide.
	const mallory = await signUpUser("Mallory", "mallory@example.com");
	const token = (
		(await (
			await apiJson(
				"POST",
				"/api/v2/tokens",
				{ name: "mcp", scopes: ["read", "write"] },
				mallory,
			)
		).json()) as { token: string }
	).token;

	const initialize = {
		jsonrpc: "2.0",
		id: 1,
		method: "initialize",
		params: {},
	};
	// Works while the account is active.
	expect((await rpc(token, initialize)).status).toBe(200);

	const users = (await (await apiGet("/api/v2/users", admin)).json()) as {
		id: string;
		email: string;
	}[];
	const mid = users.find((u) => u.email === "mallory@example.com")?.id ?? "";
	await apiJson("PATCH", `/api/v2/users/${mid}`, { disabled: true }, admin);

	// The token can no longer even establish the MCP transport.
	expect((await rpc(token, initialize)).status).toBe(401);
});

it("serves the full stateless json-rpc flow and writes through the api", async () => {
	const { cookie, ws, project, token } = await setup();

	// initialize
	const init = await rpc(token, {
		jsonrpc: "2.0",
		id: 1,
		method: "initialize",
		params: {
			protocolVersion: "2025-11-25",
			capabilities: {},
			clientInfo: { name: "vitest", version: "0.0.0" },
		},
	});
	const initResult = await rpcResult<{ serverInfo: { name: string } }>(init);
	expect(initResult.serverInfo.name).toBe("spantail");
	// Stateless: no session id is issued.
	expect(init.headers.get("mcp-session-id")).toBeNull();

	// initialized notification
	const notified = await rpc(token, {
		jsonrpc: "2.0",
		method: "notifications/initialized",
	});
	expect(notified.status).toBe(202);

	// tools/list
	const toolsRes = await rpc(token, {
		jsonrpc: "2.0",
		id: 2,
		method: "tools/list",
	});
	const tools = await rpcResult<{ tools: Array<{ name: string }> }>(toolsRes);
	expect(tools.tools.map((tool) => tool.name).sort()).toEqual([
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
	// The file-reading import tool is stdio-only and must not exist remotely.
	expect(tools.tools.map((tool) => tool.name)).not.toContain(
		"import_work_entries",
	);

	// tools/call log_work → entry persisted via the REST API loopback
	const callRes = await rpc(token, {
		jsonrpc: "2.0",
		id: 3,
		method: "tools/call",
		params: {
			name: "log_work",
			arguments: {
				workspaceId: ws.id,
				projectId: project.id,
				durationMinutes: 25,
				description: "Logged via MCP",
				tags: ["mcp"],
			},
		},
	});
	const call = await rpcResult<{
		content: Array<{ type: string; text: string }>;
		isError?: boolean;
	}>(callRes);
	expect(call.isError).toBeFalsy();
	const entry = JSON.parse(call.content[0]?.text ?? "{}") as {
		id: string;
		entryDate: string;
	};
	expect(entry.entryDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

	const listed = (await (
		await apiGet(`/api/v2/work-entries?workspaceId=${ws.id}`, cookie)
	).json()) as Array<{ id: string; description: string }>;
	expect(
		listed.some((e) => e.id === entry.id && e.description === "Logged via MCP"),
	).toBe(true);
});

it("reads a rendered report end to end over mcp", async () => {
	const { cookie, ws, project, token } = await setup();
	await apiJson(
		"POST",
		"/api/v2/work-entries",
		{
			workspaceId: ws.id,
			projectId: project.id,
			durationMinutes: 45,
			description: "Refined the report engine",
		},
		cookie,
	);
	// Creating renders inline, so the report already carries its markdown.
	const report = (await (
		await apiJson(
			"POST",
			"/api/v2/reports",
			{
				name: "Daily via MCP",
				templateId: await defaultTemplateId(cookie),
				filters: { workspaceIds: [ws.id], dateRange: "today" },
				note: "Generated through the MCP loopback",
			},
			cookie,
		)
	).json()) as { id: string };

	const callRes = await rpc(token, {
		jsonrpc: "2.0",
		id: 5,
		method: "tools/call",
		params: { name: "get_report", arguments: { id: report.id } },
	});
	const call = await rpcResult<{
		content: Array<{ type: string; text: string }>;
		isError?: boolean;
	}>(callRes);
	expect(call.isError).toBeFalsy();
	const fetched = JSON.parse(call.content[0]?.text ?? "{}") as {
		renderedMarkdown: string;
	};
	expect(fetched.renderedMarkdown).toContain("Refined the report engine");
	expect(fetched.renderedMarkdown).toContain(
		"Generated through the MCP loopback",
	);
});

it("surfaces scope errors as tool errors", async () => {
	const { ws, project, cookie } = await setup();
	const readToken = (
		(await (
			await apiJson(
				"POST",
				"/api/v2/tokens",
				{ name: "ro", scopes: ["read"] },
				cookie,
			)
		).json()) as { token: string }
	).token;

	const callRes = await rpc(readToken, {
		jsonrpc: "2.0",
		id: 4,
		method: "tools/call",
		params: {
			name: "log_work",
			arguments: {
				workspaceId: ws.id,
				projectId: project.id,
				durationMinutes: 5,
				description: "should fail",
			},
		},
	});
	const call = await rpcResult<{
		content: Array<{ type: string; text: string }>;
		isError?: boolean;
	}>(callRes);
	expect(call.isError).toBe(true);
	expect(call.content[0]?.text).toContain("insufficient_scope");
});

it("sends a report over mcp, honoring token scope and recipient rules", async () => {
	const { cookie, ws, token } = await setup();
	const bo = await signUpUser("Bo", "bo@example.com");
	const outsider = await signUpUser("Out", "out@example.com");
	await apiJson(
		"POST",
		`/api/v2/workspaces/${ws.id}/members`,
		{ email: "bo@example.com" },
		cookie,
	);
	const idOf = async (c: string) =>
		(
			(await (await apiGet("/api/v2/me", c)).json()) as {
				user: { id: string };
			}
		).user.id;
	const outsiderId = await idOf(outsider);
	const report = (await (
		await apiJson(
			"POST",
			"/api/v2/reports",
			{
				name: "Weekly via MCP",
				templateId: await defaultTemplateId(cookie),
				filters: { workspaceIds: [ws.id], dateRange: "today" },
			},
			cookie,
		)
	).json()) as { id: string };

	let rpcId = 10;
	const callTool = async (tok: string, name: string, args: unknown) =>
		rpcResult<{
			content: Array<{ type: string; text: string }>;
			isError?: boolean;
		}>(
			await rpc(tok, {
				jsonrpc: "2.0",
				id: rpcId++,
				method: "tools/call",
				params: { name, arguments: args },
			}),
		);

	// Resolve recipients by name, as an agent would.
	const listed = await callTool(token, "list_report_recipients", {
		id: report.id,
	});
	expect(listed.isError).toBeFalsy();
	const recipients = JSON.parse(listed.content[0]?.text ?? "[]") as Array<{
		id: string;
		name: string;
	}>;
	const boId = recipients.find((r) => r.name === "Bo")?.id;
	expect(boId).toBeDefined();

	// A read-only token cannot send.
	const readToken = (
		(await (
			await apiJson(
				"POST",
				"/api/v2/tokens",
				{ name: "ro", scopes: ["read"] },
				cookie,
			)
		).json()) as { token: string }
	).token;
	const denied = await callTool(readToken, "send_report", {
		id: report.id,
		recipientUserIds: [boId],
	});
	expect(denied.isError).toBe(true);
	expect(denied.content[0]?.text).toContain("insufficient_scope");

	// No recipient and no self-copy, or an ineligible recipient: REST 400.
	const empty = await callTool(token, "send_report", { id: report.id });
	expect(empty.isError).toBe(true);
	expect(empty.content[0]?.text).toContain("API error 400 (bad_request)");
	expect(empty.content[0]?.text).toContain(
		"Select at least one recipient or send to yourself",
	);
	const ineligible = await callTool(token, "send_report", {
		id: report.id,
		recipientUserIds: [outsiderId],
	});
	expect(ineligible.isError).toBe(true);
	expect(ineligible.content[0]?.text).toContain("API error 400 (bad_request)");

	const sent = await callTool(token, "send_report", {
		id: report.id,
		recipientUserIds: [boId],
		sendToSelf: true,
		message: "This week's report",
	});
	expect(sent.isError).toBeFalsy();
	expect(JSON.parse(sent.content[0]?.text ?? "{}")).toEqual({ delivered: 1 });

	// Both Bo and the sender find it in their inbox.
	for (const c of [bo, cookie]) {
		const inbox = (await (
			await apiGet("/api/v2/messages?folder=inbox", c)
		).json()) as Array<{ reportName: string }>;
		expect(inbox.map((i) => i.reportName)).toContain("Weekly via MCP");
	}

	const history = await callTool(token, "list_report_sends", {
		id: report.id,
	});
	expect(history.isError).toBeFalsy();
	expect(JSON.parse(history.content[0]?.text ?? "[]")).toMatchObject([
		{
			message: "This week's report",
			recipientNames: ["Bo"],
			recipientCount: 1,
		},
	]);
});

it("triages received reports over mcp: react, comment, and archive", async () => {
	const { cookie, ws } = await setup();
	const bo = await signUpUser("Bo", "bo@example.com");
	const outsider = await signUpUser("Out", "out@example.com");
	await apiJson(
		"POST",
		`/api/v2/workspaces/${ws.id}/members`,
		{ email: "bo@example.com" },
		cookie,
	);
	const tokenFor = async (c: string, scopes: string[]) =>
		(
			(await (
				await apiJson("POST", "/api/v2/tokens", { name: "mcp", scopes }, c)
			).json()) as { token: string }
		).token;
	const boToken = await tokenFor(bo, ["read", "write"]);
	const boReadToken = await tokenFor(bo, ["read"]);
	const boWriteToken = await tokenFor(bo, ["write"]);
	const outsiderToken = await tokenFor(outsider, ["read", "write"]);
	const boId = (
		(await (await apiGet("/api/v2/me", bo)).json()) as {
			user: { id: string };
		}
	).user.id;
	const report = (await (
		await apiJson(
			"POST",
			"/api/v2/reports",
			{
				name: "Admin daily",
				templateId: await defaultTemplateId(cookie),
				filters: { workspaceIds: [ws.id], dateRange: "today" },
			},
			cookie,
		)
	).json()) as { id: string };
	await apiJson(
		"POST",
		`/api/v2/reports/${report.id}/sends`,
		{ recipientUserIds: [boId] },
		cookie,
	);

	let rpcId = 100;
	const callTool = async (tok: string, name: string, args: unknown) => {
		const result = await rpcResult<{
			content: Array<{ type: string; text: string }>;
			isError?: boolean;
		}>(
			await rpc(tok, {
				jsonrpc: "2.0",
				id: rpcId++,
				method: "tools/call",
				params: { name, arguments: args },
			}),
		);
		const text = result.content[0]?.text ?? "";
		return { isError: result.isError === true, text };
	};
	const data = async <T>(tok: string, name: string, args: unknown) => {
		const result = await callTool(tok, name, args);
		expect(result.isError, result.text).toBe(false);
		return JSON.parse(result.text) as T;
	};

	// List the inbox and open the message, as an agent would.
	const inbox = await data<
		Array<{ id: string; reportName: string; reportContentId: string }>
	>(boToken, "list_messages", {});
	expect(inbox.map((m) => m.reportName)).toEqual(["Admin daily"]);
	const [item] = inbox;
	if (!item) throw new Error("missing message");
	const opened = await data<{ senderName: string; renderedMarkdown: string }>(
		boToken,
		"get_message",
		{ id: item.id },
	);
	expect(opened.senderName).toBe("Admin");
	expect(opened.renderedMarkdown.length).toBeGreaterThan(0);
	const contentId = item.reportContentId;

	// A read-only token reads but cannot write.
	expect(
		(
			await callTool(boReadToken, "get_report_discussion", {
				reportContentId: contentId,
			})
		).isError,
	).toBe(false);
	for (const [name, args] of [
		["add_report_reaction", { reportContentId: contentId, emoji: "+1" }],
		["remove_report_reaction", { reportContentId: contentId, emoji: "+1" }],
		["add_report_comment", { reportContentId: contentId, body: "hi" }],
		["set_message_read", { id: item.id, read: true }],
		["set_message_flags", { id: item.id, archived: true }],
	] as const) {
		const denied = await callTool(boReadToken, name, args);
		expect(denied.isError, name).toBe(true);
		expect(denied.text, name).toContain("insufficient_scope");
	}

	// A non-participant can neither read nor write the discussion.
	for (const name of ["get_report_discussion", "add_report_reaction"]) {
		const hidden = await callTool(outsiderToken, name, {
			reportContentId: contentId,
			emoji: "+1",
		});
		expect(hidden.isError, name).toBe(true);
		expect(hidden.text, name).toContain("API error 404");
	}

	// Adding the same reaction twice keeps it (no toggle back).
	for (let i = 0; i < 2; i++) {
		expect(
			await data(boToken, "add_report_reaction", {
				reportContentId: contentId,
				emoji: "+1",
			}),
		).toEqual([
			{ emoji: "+1", count: 1, reactedByMe: true, userNames: ["Bo"] },
		]);
	}

	const comment = await data<{ id: string; body: string }>(
		boToken,
		"add_report_comment",
		{ reportContentId: contentId, body: "Thanks, looks good" },
	);
	expect(comment.body).toBe("Thanks, looks good");
	await data(boToken, "set_message_read", { id: item.id, read: true });
	// Flagging needs only the write scope (no read-scoped lookup first).
	await data(boWriteToken, "set_message_flags", {
		id: item.id,
		archived: true,
	});

	expect(await data(boToken, "list_messages", {})).toEqual([]);
	const archived = await data<Array<{ id: string; readAt: string | null }>>(
		boToken,
		"list_messages",
		{ folder: "archive" },
	);
	expect(archived.map((m) => m.id)).toEqual([item.id]);
	expect(archived[0]?.readAt).not.toBeNull();

	// The sender sees the reaction and comment, and reacts to the comment.
	const adminToken = await tokenFor(cookie, ["read", "write"]);
	await data(adminToken, "add_report_reaction", {
		reportContentId: contentId,
		commentId: comment.id,
		emoji: "heart",
	});
	const discussion = await data<{
		reactions: Array<{ emoji: string; count: number }>;
		comments: Array<{
			id: string;
			body: string;
			editable: boolean;
			reactions: Array<{ emoji: string; count: number }>;
		}>;
	}>(adminToken, "get_report_discussion", { reportContentId: contentId });
	expect(discussion.reactions).toMatchObject([{ emoji: "+1", count: 1 }]);
	expect(discussion.comments).toMatchObject([
		{
			body: "Thanks, looks good",
			editable: false,
			reactions: [{ emoji: "heart", count: 1 }],
		},
	]);

	// Only the author edits or deletes; removals are idempotent.
	const notAuthor = await callTool(adminToken, "update_report_comment", {
		reportContentId: contentId,
		commentId: comment.id,
		body: "hijacked",
	});
	expect(notAuthor.isError).toBe(true);
	expect(
		await data(boToken, "update_report_comment", {
			reportContentId: contentId,
			commentId: comment.id,
			body: "Edited",
		}),
	).toMatchObject({ body: "Edited" });
	for (let i = 0; i < 2; i++) {
		expect(
			await data(adminToken, "remove_report_reaction", {
				reportContentId: contentId,
				commentId: comment.id,
				emoji: "heart",
			}),
		).toEqual([]);
	}
	expect(
		await data(boToken, "delete_report_comment", {
			reportContentId: contentId,
			commentId: comment.id,
		}),
	).toEqual({ deleted: comment.id });
	await data(boToken, "remove_report_reaction", {
		reportContentId: contentId,
		emoji: "+1",
	});
	expect(
		await data(boToken, "get_report_discussion", {
			reportContentId: contentId,
		}),
	).toMatchObject({ shared: true, reactions: [], comments: [] });
});
