#!/usr/bin/env node
// Injects per-instance deploy settings into wrangler.jsonc at build time: the
// D1 database_id and, optionally, the workers.dev opt-out.
//
// Workers Builds (and any CI) checks out a fresh, ephemeral copy of the repo,
// so the placeholder database_id in wrangler.jsonc must be replaced with the
// self-hoster's real D1 id BEFORE `vite build` — the Cloudflare Vite plugin
// bakes a resolved wrangler config into dist/<worker>/wrangler.json, and
// `wrangler deploy` ships that snapshot, so an injection that ran after the
// build would never reach the deployed Worker. Hence the `build` script runs
// this first (before vite build), not the deploy step. The id is supplied as the
// `D1_DATABASE_ID` build variable — the ONLY per-instance value a fork needs,
// which is why nothing has to be committed to the fork (keeping "Sync fork"
// conflict-free). Everything else (Worker name, DB/bucket names, rate-limit
// namespace, DO bindings) is account-scoped and identical across forks.
//
// D1_DATABASE_ID — three modes, all idempotent:
//   1. D1_DATABASE_ID unset            -> no-op (local dev / manual wrangler flow)
//   2. placeholder id present          -> replace it with D1_DATABASE_ID
//   3. a different real id already set  -> error (surface configuration drift)
//
// WORKERS_DEV=false — opt out of the *.workers.dev URL (issue #294). Wrangler
// has no `deploy` flag for this; only the `workers_dev` / `preview_urls` config
// keys control it, and an omitted `workers_dev` re-enables the route on every
// deploy. So an instance behind Cloudflare Access on a custom domain sets this
// build variable and the script adds `"workers_dev": false` and
// `"preview_urls": false` (Version/Preview URLs are workers.dev subdomains too).
// Unset or "true" -> no-op, keeping the default. A key already present with
// another value is an error, like D1 id drift.
//
// Zero dependencies: wrangler.jsonc is JSONC (comments), so JSON.parse would
// throw — we operate on the raw text with a literal replacement instead.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PLACEHOLDER = "00000000-0000-0000-0000-000000000000";
// Defaults to the app's wrangler.jsonc; an explicit argv path lets the test
// point the script at a throwaway copy instead of mutating the real config.
const CONFIG_PATH =
	process.argv[2] ??
	join(dirname(fileURLToPath(import.meta.url)), "..", "wrangler.jsonc");

let source = readFileSync(CONFIG_PATH, "utf8");
const original = source;

// Logs and exits non-zero; both injections share this for refusals.
function fail(message) {
	console.error(`[inject-deploy-config] ${message}`);
	process.exit(1);
}

injectDatabaseId();
injectWorkersDevOptOut();

if (source !== original) writeFileSync(CONFIG_PATH, source, "utf8");

function injectDatabaseId() {
	const databaseId = process.env.D1_DATABASE_ID?.trim();
	if (!databaseId) {
		console.log(
			`[inject-deploy-config] D1_DATABASE_ID not set; leaving database_id unchanged.`,
		);
		return;
	}

	// Matches a `"database_id": "<value>"` field, capturing (prefix, value, suffix).
	// Both the drift check and the write scope to this pattern so the script only
	// ever reads and mutates database_id values — never the placeholder string
	// should it appear in a comment or some other field.
	const databaseIdField = () => /("database_id"\s*:\s*")([^"]*)(")/g;

	// Collect every configured database_id so drift is detected even if the file
	// grows more than one D1 binding later.
	const ids = [...source.matchAll(databaseIdField())].map((m) => m[2]);

	if (ids.length === 0) fail(`No database_id field found in ${CONFIG_PATH}.`);

	const drifted = ids.filter((id) => id !== PLACEHOLDER && id !== databaseId);
	if (drifted.length > 0) {
		fail(
			`${CONFIG_PATH} already pins database_id ${drifted.join(
				", ",
			)}, which differs from D1_DATABASE_ID (${databaseId}).\n` +
				"Refusing to overwrite a committed id. Reset it to the placeholder " +
				`(${PLACEHOLDER}) or align D1_DATABASE_ID with the committed value.`,
		);
	}

	if (!ids.includes(PLACEHOLDER)) {
		console.log(
			`[inject-deploy-config] database_id already set to ${databaseId}; nothing to do.`,
		);
		return;
	}

	source = source.replace(databaseIdField(), (full, pre, value, post) =>
		value === PLACEHOLDER ? `${pre}${databaseId}${post}` : full,
	);
	console.log(
		`[inject-deploy-config] Injected D1_DATABASE_ID (${databaseId}) into ${CONFIG_PATH}.`,
	);
}

function injectWorkersDevOptOut() {
	const value = process.env.WORKERS_DEV?.trim().toLowerCase();
	if (!value || value === "true") return;
	if (value !== "false") {
		fail(
			`WORKERS_DEV must be "true" or "false" (or unset), got "${process.env.WORKERS_DEV}".`,
		);
	}

	// JSONC, so no JSON.parse: search a comment-blanked copy (same offsets) so a
	// key or brace inside a comment is never taken for a real one.
	const code = blankComments(source);
	const missing = [];
	for (const key of ["workers_dev", "preview_urls"]) {
		const match = code.match(new RegExp(`"${key}"\\s*:\\s*(\\w+)`));
		if (!match) missing.push(key);
		else if (match[1] !== "false") {
			fail(
				`${CONFIG_PATH} already sets ${key} to ${match[1]}, which conflicts with WORKERS_DEV=false.`,
			);
		}
	}
	if (missing.length === 0) {
		console.log(
			"[inject-deploy-config] workers_dev / preview_urls already false; nothing to do.",
		);
		return;
	}

	// Insert right after the root object's opening brace.
	const at = code.indexOf("{") + 1;
	if (at === 0) fail(`No root object found in ${CONFIG_PATH}.`);
	const fields = missing.map((key) => `\n\t"${key}": false,`).join("");
	source = `${source.slice(0, at)}${fields}${source.slice(at)}`;
	console.log(
		`[inject-deploy-config] WORKERS_DEV=false: set ${missing.join(", ")} to false in ${CONFIG_PATH}.`,
	);
}

// Replaces every `//` and `/* */` comment with spaces (newlines kept), leaving
// strings intact, so offsets in the result match the original text.
function blankComments(text) {
	let out = "";
	let i = 0;
	while (i < text.length) {
		const ch = text[i];
		if (ch === '"') {
			let j = i + 1;
			while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
			out += text.slice(i, j + 1);
			i = j + 1;
		} else if (text.startsWith("//", i) || text.startsWith("/*", i)) {
			const block = text[i + 1] === "*";
			let end = block ? text.indexOf("*/", i + 2) : text.indexOf("\n", i);
			if (end === -1) end = text.length;
			else if (block) end += 2;
			out += text.slice(i, end).replace(/[^\n]/g, " ");
			i = end;
		} else {
			out += ch;
			i++;
		}
	}
	return out;
}
