import { execFileSync } from "node:child_process";
import pkg from "./package.json";

// The running instance's product version, resolved at build time. Shared by the
// Vite build and the test build so `__APP_VERSION__` resolves the same way in
// both.
//
// package.json declares the product version, and the release workflow refuses a
// `vX.Y.Z` tag that does not match it (see docs/releasing.md). It is all a deploy
// usually has: a repository made by the Deploy to Cloudflare button shares no
// history with the upstream one, and Workers Builds clones no tags. A checkout
// that does have a release tag in its history uses `git describe` instead, which
// tells builds between two releases apart, e.g. "v2.0.0-7-gfe9cc5b".

function git(args: string[]): string {
	return execFileSync("git", args, {
		cwd: import.meta.dirname,
		encoding: "utf8",
		// Keep "fatal: No names found" out of the build log.
		stdio: ["ignore", "pipe", "ignore"],
	}).trim();
}

// Only product tags count: the CLI ships on its own `cli-vX.Y.Z` tags, which
// would otherwise win whenever one is newer.
function describe(): string {
	return git(["describe", "--tags", "--match", "v[0-9]*"]);
}

// wrangler.jsonc is excluded: the deploy-config injection
// (scripts/inject-deploy-config.mjs) rewrites it before every build, and a
// per-instance D1 id must not mark an otherwise pristine release build "-dirty".
function isDirty(): boolean {
	// -uno matches `git describe --dirty` semantics (tracked files only); `top`
	// covers the whole repository whatever the cwd.
	return (
		git([
			"status",
			"--porcelain",
			"-uno",
			"--",
			":(top)",
			":(exclude)wrangler.jsonc",
		]) !== ""
	);
}

export function resolveAppVersion(): string {
	try {
		const version = describe();
		return isDirty() ? `${version}-dirty` : version;
	} catch {
		return `v${pkg.version}`;
	}
}
