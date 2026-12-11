import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createDb } from "@spantail/db";
import { SpantailClient } from "@spantail/sdk";
import { registerSpantailTools } from "@spantail/sdk/mcp";
import { createLegacyMcpHandler } from "agents/mcp";
import type { Context, Hono } from "hono";

import { appBaseUrl } from "./lib/app-base-url";
import { AppError } from "./lib/errors";
import { markMcpLoopback } from "./lib/mcp-loopback";
import {
	MCP_CHALLENGE_SCOPES,
	mcpResource,
	mcpResourceMetadataUrl,
} from "./lib/oauth-server";
import { resolveBearerToken } from "./middleware/auth";
import type { AppEnv } from "./types";

/**
 * Mounts the remote MCP endpoint. MCP is a client of the REST API: every tool
 * call goes through the API via an in-process loopback fetch with the
 * caller's Authorization header, so the API's own authentication checks the
 * credential and its scopes. Before a session starts, the endpoint runs the
 * same check for `/mcp`'s resource; a request without a valid credential gets
 * the MCP authorization challenge, which points the client at the
 * protected-resource metadata and starts the OAuth flow.
 */
export function registerMcpRoute(app: Hono<AppEnv>): void {
	app.all("/mcp", async (c) => {
		const baseUrl = appBaseUrl(c.env, c.req.raw);
		const header = c.req.header("authorization");
		const token = header?.startsWith("Bearer ")
			? header.slice("Bearer ".length)
			: undefined;
		if (!token) return challenge(c, baseUrl);

		c.set("db", createDb(c.env.DB));
		try {
			const auth = await resolveBearerToken(c, token, mcpResource(baseUrl));
			// An ingest token may only send activity, and a device's API token is
			// for the machine's own CLI and its stdio server, which call the REST
			// API: neither signs a client in to /mcp.
			if (auth.via === "ingest" || auth.via === "device") {
				return challenge(c, baseUrl, true);
			}
		} catch (error) {
			if (error instanceof AppError && error.status === 401) {
				return challenge(c, baseUrl, true);
			}
			throw error;
		}

		const client = new SpantailClient({
			baseUrl: new URL(c.req.url).origin,
			token,
			client: "mcp",
			// In-process loopback into this same Worker; no network round trip.
			// Marked so the API accepts a token bound to /mcp on it.
			fetch: async (input, init) =>
				app.fetch(
					markMcpLoopback(new Request(input, init)),
					c.env,
					c.executionCtx,
				),
		});
		const server = new McpServer({ name: "spantail", version: "0.1.0" });
		registerSpantailTools(server, client);

		// Stateless: no session ids, plain JSON responses.
		const handler = createLegacyMcpHandler(server, {
			route: "/mcp",
			sessionIdGenerator: undefined,
			enableJsonResponse: true,
		});
		// Hono's ExecutionContext interface and the workers-types one differ only
		// in the generic `props` parameter; they are structurally interchangeable.
		return handler(
			c.req.raw,
			c.env,
			c.executionCtx as Parameters<typeof handler>[2],
		);
	});
}

/**
 * 401 with the MCP authorization challenge (RFC 9728 / RFC 6750): where the
 * protected-resource metadata is and which scopes to ask for.
 */
function challenge(
	c: Context<AppEnv>,
	baseUrl: string,
	invalidToken = false,
): Response {
	const params = [
		...(invalidToken ? ['error="invalid_token"'] : []),
		`resource_metadata="${mcpResourceMetadataUrl(baseUrl)}"`,
		`scope="${MCP_CHALLENGE_SCOPES.join(" ")}"`,
	];
	return c.json(
		{
			error: {
				code: "unauthorized",
				message: "Sign in to Spantail to use its MCP server",
			},
		},
		401,
		{ "WWW-Authenticate": `Bearer ${params.join(", ")}` },
	);
}
