import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

/**
 * Facts a hook reads from the machine, never from the network: the git
 * repository the agent ran in, the repository's link file, and whether the
 * repository is excluded from Spantail.
 */

function git(dir: string, args: string[]): string | null {
	try {
		const out = execFileSync("git", ["-C", dir, ...args], {
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
			timeout: 2000,
		}).trim();
		return out || null;
	} catch {
		return null;
	}
}

export function gitTopLevel(dir: string): string | null {
	return git(dir, ["rev-parse", "--show-toplevel"]);
}

export function gitOriginUrl(dir: string): string | null {
	return git(dir, ["remote", "get-url", "origin"]);
}

export function gitBranch(dir: string): string | null {
	const branch = git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]);
	return branch && branch !== "HEAD" ? branch : null;
}

/** A JSON object file of at most `maxBytes`, or null. */
function readSmallJson(
	file: string,
	maxBytes: number,
): Record<string, unknown> | null {
	try {
		if (statSync(file).size > maxBytes) return null;
		const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
		return typeof parsed === "object" &&
			parsed !== null &&
			!Array.isArray(parsed)
			? (parsed as Record<string, unknown>)
			: null;
	} catch {
		return null;
	}
}

/**
 * Whether a repository is kept out of Spantail: its untracked
 * `.claude/settings.local.json` turns Claude Code's exporters off, and the
 * hooks and the re-read honor the same setting (Claude Code only — Codex
 * ignores a repository's telemetry settings).
 */
export function isExcludedRepository(projectDir: string): boolean {
	const settings = readSmallJson(
		path.join(projectDir, ".claude", "settings.local.json"),
		1024 * 1024,
	);
	const env = settings?.env as Record<string, unknown> | undefined;
	return (
		env?.OTEL_LOGS_EXPORTER === "none" || env?.OTEL_METRICS_EXPORTER === "none"
	);
}

export interface Destination {
	workspaceId?: string;
	projectId?: string;
}

/** An id from an untrusted file: a short string of the id charset, or nothing. */
function linkId(value: unknown): string | undefined {
	return typeof value === "string" && /^[A-Za-z0-9._-]{1,64}$/.test(value)
		? value
		: undefined;
}

function fromLink(link: Record<string, unknown>): Destination {
	const workspaceId = linkId(link.workspaceId);
	if (!workspaceId) return {};
	const projectId = linkId(link.projectId);
	return projectId ? { workspaceId, projectId } : { workspaceId };
}

/**
 * The explicit destination: a launch-time setting (`SPANTAIL_WORKSPACE_ID`,
 * `SPANTAIL_PROJECT_ID`) wins; otherwise the repository's link file —
 * `.spantail/config.local.json` (personal), which replaces
 * `.spantail/config.json` (shared) entirely while it exists. A cloned
 * repository is untrusted input, so only the two ids are read from it, and
 * the server still checks them against the user's memberships.
 */
export function explicitDestination(
	env: Record<string, string | undefined>,
	repoRoot: string | null,
): Destination {
	const workspaceId = env.SPANTAIL_WORKSPACE_ID?.trim();
	if (workspaceId) {
		const projectId = env.SPANTAIL_PROJECT_ID?.trim();
		return projectId ? { workspaceId, projectId } : { workspaceId };
	}
	if (!repoRoot) return {};
	for (const name of ["config.local.json", "config.json"]) {
		const link = readSmallJson(path.join(repoRoot, ".spantail", name), 4096);
		if (link) return fromLink(link);
	}
	return {};
}
