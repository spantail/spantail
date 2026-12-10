import { isNewerVersion } from "@spantail/core";
import { SpantailClient } from "@spantail/sdk";

import type { CliContext } from "./context";
import { CliError } from "./errors";
import { loadSignin } from "./signin-credentials";
import { MIN_SERVER_VERSION } from "./version";

export interface Connection {
	baseUrl: string;
	token: string;
}

/**
 * Resolves the API connection: the machine's sign-in (its device's API
 * token), unless SPANTAIL_API_URL and SPANTAIL_API_TOKEN are both set, which
 * take over together. A lone variable is ignored, so the device's token is
 * never sent to a server other than the one it was issued by.
 */
export function resolveConnection(ctx: CliContext): Connection | null {
	const envUrl = ctx.env.SPANTAIL_API_URL;
	const envToken = ctx.env.SPANTAIL_API_TOKEN;
	if (envUrl && envToken) return { baseUrl: envUrl, token: envToken };
	const signin = loadSignin(ctx.configDir);
	if (!signin) return null;
	return { baseUrl: signin.baseUrl, token: signin.apiToken };
}

export function requireConnection(ctx: CliContext): Connection {
	const connection = resolveConnection(ctx);
	if (!connection) {
		throw new CliError("this machine is not signed in; run `spantail signin`");
	}
	return connection;
}

/**
 * Warns once per client when the server is older than the CLI expects. The
 * server stamps every /api response with its version, so this costs no extra
 * request. It only warns: an older server usually still works, and the version
 * is `git describe` output, which reads `unknown` or an off-tag string on
 * clone/fork builds — `isNewerVersion` returns false for those, so they stay
 * silent. Warnings go to stderr because `spantail mcp` speaks MCP on stdout.
 */
function serverVersionWarner(
	ctx: CliContext,
): (version: string | null) => void {
	let warned = false;
	return (version) => {
		if (warned || !version) return;
		if (!isNewerVersion(MIN_SERVER_VERSION, version)) return;
		warned = true;
		ctx.stderr.write(
			`spantail: server ${version} is older than ${MIN_SERVER_VERSION}, the oldest version this CLI is tested against; some commands may fail\n`,
		);
	};
}

export function createClient(
	ctx: CliContext,
	options: { baseUrl: string; token: string; client?: "cli" | "mcp" },
): SpantailClient {
	const inner =
		ctx.fetch ??
		((...args: Parameters<typeof fetch>) => globalThis.fetch(...args));
	const warnIfServerIsOld = serverVersionWarner(ctx);
	const wrapped = (async (input, init) => {
		let response: Response;
		// Translate network-level failures (DNS, connection refused) into a
		// user-facing message naming the server. Scoped to the request itself so
		// nothing below is mistaken for one.
		try {
			response = await inner(input, init);
		} catch (error) {
			const detail =
				error instanceof Error
					? error.cause instanceof Error
						? error.cause.message
						: error.message
					: String(error);
			throw new CliError(`could not reach ${options.baseUrl} (${detail})`);
		}
		warnIfServerIsOld(response.headers.get("x-spantail-version"));
		return response;
	}) as typeof fetch;
	return new SpantailClient({
		baseUrl: options.baseUrl,
		token: options.token,
		fetch: wrapped,
		client: options.client ?? "cli",
	});
}
