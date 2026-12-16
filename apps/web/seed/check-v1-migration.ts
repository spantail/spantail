import { execFileSync } from "node:child_process";

import { repoRoot } from "./exec";

/**
 * Compares the V1 agent sessions with their V2 copies (migrations 0019-0022,
 * docs/data-model.md, Migration from V1). Read-only: it only runs SELECTs.
 *
 *   pnpm db:check-v1-migration            # the local D1 (a dry run's copy)
 *   pnpm db:check-v1-migration --remote   # the deployed D1
 *   pnpm db:check-v1-migration --remote --database <name>
 *                                         # another D1, e.g. a dry run's copy
 *
 * Before the migration it prints the V1 side: what the migration is expected
 * to produce. After it, each V1 figure sits next to its V2 counterpart, and the
 * script exits non-zero when a figure that must match does not. It reads the V1
 * tables, which migration 0034 drops: run it on a copy migrated up to 0033
 * (docs/deploy.md, Upgrading to v2.0.0).
 */

const target = process.argv.includes("--remote") ? "--remote" : "--local";
const databaseFlag = process.argv.indexOf("--database");
/** The wrangler binding, or another D1's name. */
const database =
	databaseFlag < 0 ? "DB" : (process.argv[databaseFlag + 1] ?? "DB");

/** V2 rows carried over from V1: they keep their V1 id. */
const MIGRATED = "s.id IN (SELECT id FROM agent_entries)";

/** Sums one token bucket of the V1 sessions as the migration does. */
function v1Tokens(eventKey: string, rollupKey: string): string {
	return `(SELECT coalesce(sum(coalesce(CAST(json_extract(ev.usage, '$.${eventKey}') AS INTEGER), 0)), 0)
			FROM agent_entries e JOIN agent_events ev
				ON ev.agent_id = e.agent_id AND ev.session_id = e.session_id)
		+ (SELECT coalesce(sum(coalesce(json_extract(e.usage, '$.${rollupKey}'), 0)), 0)
			FROM agent_entries e
			WHERE NOT EXISTS (SELECT 1 FROM agent_events ev
				WHERE ev.agent_id = e.agent_id AND ev.session_id = e.session_id))`;
}

function v2Tokens(key: string): string {
	return `(SELECT coalesce(sum(json_extract(u.value, '$.${key}')), 0)
		FROM agent_sessions s, json_each(s.usage) u WHERE ${MIGRATED})`;
}

/** A per-group count that differs between the two sides. */
function groupMismatches(v1Column: string, v2Column: string): string {
	const a = `SELECT ${v1Column} AS k, count(*) AS n FROM agent_entries GROUP BY 1`;
	const b = `SELECT ${v2Column} AS k, count(*) AS n FROM agent_sessions s WHERE ${MIGRATED} GROUP BY 1`;
	return `((SELECT count(*) FROM (${a} EXCEPT ${b})) + (SELECT count(*) FROM (${b} EXCEPT ${a})))`;
}

/** [label, V1 SQL, V2 SQL, must match]. V2 SQL null: informational only. */
const FIGURES: [string, string, string | null, boolean][] = [
	[
		"sessions",
		"(SELECT count(*) FROM agent_entries)",
		`(SELECT count(*) FROM agent_sessions s WHERE ${MIGRATED})`,
		true,
	],
	[
		"users with sessions",
		"(SELECT count(DISTINCT owner_user_id) FROM agent_entries)",
		`(SELECT count(DISTINCT user_id) FROM agent_sessions s WHERE ${MIGRATED})`,
		true,
	],
	[
		"workspaces with sessions",
		"(SELECT count(DISTINCT workspace_id) FROM agent_entries)",
		`(SELECT count(DISTINCT workspace_id) FROM agent_sessions s WHERE ${MIGRATED})`,
		true,
	],
	[
		"users whose count differs",
		"0",
		groupMismatches("owner_user_id", "user_id"),
		true,
	],
	[
		"workspaces whose count differs",
		"0",
		groupMismatches("workspace_id", "workspace_id"),
		true,
	],
	[
		"projects whose count differs",
		"0",
		groupMismatches("project_id", "project_id"),
		true,
	],
	[
		"sessions with another start",
		"0",
		`(SELECT count(*) FROM agent_sessions s JOIN agent_entries e ON e.id = s.id
			WHERE s.started_at IS NOT e.started_at)`,
		true,
	],
	[
		"input tokens",
		v1Tokens("input_tokens", "inputTokens"),
		v2Tokens("inputTokens"),
		true,
	],
	[
		"output tokens",
		v1Tokens("output_tokens", "outputTokens"),
		v2Tokens("outputTokens"),
		true,
	],
	[
		"cache read tokens",
		v1Tokens("cache_read_input_tokens", "cacheReadTokens"),
		v2Tokens("cacheReadTokens"),
		true,
	],
	[
		"cache creation tokens",
		v1Tokens("cache_creation_input_tokens", "cacheCreationTokens"),
		v2Tokens("cacheCreationTokens"),
		true,
	],
	[
		"sessions with token usage",
		`(SELECT count(*) FROM agent_entries e WHERE coalesce(
				json_extract(e.usage, '$.inputTokens'), json_extract(e.usage, '$.outputTokens'),
				json_extract(e.usage, '$.cacheReadTokens'), json_extract(e.usage, '$.cacheCreationTokens')
			) IS NOT NULL
			OR EXISTS (SELECT 1 FROM agent_events ev
				WHERE ev.agent_id = e.agent_id AND ev.session_id = e.session_id))`,
		`(SELECT count(*) FROM agent_sessions s WHERE ${MIGRATED} AND s.usage IS NOT NULL)`,
		true,
	],
	[
		"sessions with only a total (unknown in V2)",
		`(SELECT count(*) FROM agent_entries e WHERE e.usage IS NOT NULL
			AND coalesce(
				json_extract(e.usage, '$.inputTokens'), json_extract(e.usage, '$.outputTokens'),
				json_extract(e.usage, '$.cacheReadTokens'), json_extract(e.usage, '$.cacheCreationTokens')
			) IS NULL
			AND NOT EXISTS (SELECT 1 FROM agent_events ev
				WHERE ev.agent_id = e.agent_id AND ev.session_id = e.session_id))`,
		null,
		false,
	],
	[
		"sessions with branches",
		"(SELECT count(*) FROM agent_entries WHERE json_array_length(context, '$.branches') > 0)",
		`(SELECT count(*) FROM agent_sessions s WHERE ${MIGRATED} AND s.branches IS NOT NULL)`,
		true,
	],
	[
		"sessions with references",
		"(SELECT count(*) FROM agent_entries WHERE json_array_length(context, '$.refs') > 0)",
		`(SELECT count(*) FROM agent_sessions s WHERE ${MIGRATED} AND s.refs IS NOT NULL)`,
		true,
	],
	[
		"sessions with a repository",
		"(SELECT count(*) FROM agent_entries WHERE json_array_length(context, '$.repositories') > 0)",
		`(SELECT count(*) FROM agent_sessions s WHERE ${MIGRATED} AND s.repository_url IS NOT NULL)`,
		false,
	],
	[
		"  of which more than one (first kept)",
		"(SELECT count(*) FROM agent_entries WHERE json_array_length(context, '$.repositories') > 1)",
		null,
		false,
	],
	[
		"session ids sent through two agents (suffixed)",
		`(SELECT count(*) FROM (SELECT row_number() OVER (
			PARTITION BY owner_user_id, session_id ORDER BY started_at, id) AS n
			FROM agent_entries) WHERE n > 1)`,
		`(SELECT count(*) FROM agent_sessions s WHERE ${MIGRATED}
			AND s.product_session_id LIKE '%~v1:%')`,
		true,
	],
	[
		"model calls",
		`(SELECT count(*) FROM agent_events ev WHERE EXISTS (SELECT 1 FROM agent_entries e
			WHERE e.agent_id = ev.agent_id AND e.session_id = ev.session_id))`,
		`(SELECT count(*) FROM agent_session_events ev
			WHERE ev.agent_session_id IN (SELECT id FROM agent_entries))`,
		true,
	],
	[
		"model calls without a session (not carried over)",
		`(SELECT count(*) FROM agent_events ev WHERE NOT EXISTS (SELECT 1 FROM agent_entries e
			WHERE e.agent_id = ev.agent_id AND e.session_id = ev.session_id))`,
		null,
		false,
	],
	[
		"work-entry links to a session",
		"(SELECT count(*) FROM work_entry_agent_entries)",
		`(SELECT count(*) FROM work_entry_agent_entries l
			WHERE l.agent_session_id IN (SELECT id FROM agent_sessions))`,
		true,
	],
];

function query(sql: string): Record<string, number> {
	const out = execFileSync(
		"pnpm",
		[
			"--silent",
			"--filter",
			"web",
			"exec",
			"wrangler",
			"d1",
			"execute",
			database,
			target,
			"--json",
			"--command",
			sql,
		],
		{ cwd: repoRoot, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
	);
	const [result] = JSON.parse(out) as { results: Record<string, number>[] }[];
	return result?.results[0] ?? {};
}

function main(): void {
	// One query per side; each figure is a column, named by its index.
	const v1 = query(
		`SELECT ${FIGURES.map(([, sql], i) => `${sql} AS f${i}`).join(",\n")}`,
	);
	const v2Figures = FIGURES.flatMap(([, , sql], i) =>
		sql ? [`${sql} AS f${i}`] : [],
	);
	const v2 = query(`SELECT ${v2Figures.join(",\n")}`);
	const migrated = (v2.f0 ?? 0) > 0;

	console.log(
		migrated
			? `V1 → V2 agent-session migration (${target.slice(2)} D1)\n`
			: `Not migrated yet (${target.slice(2)} D1): the V1 side below is what to expect.\n`,
	);
	const width = Math.max(...FIGURES.map(([label]) => label.length));
	console.log(
		`${"".padEnd(width)}  ${"V1".padStart(14)}  ${"V2".padStart(14)}`,
	);
	let failed = 0;
	FIGURES.forEach(([label, , v2Sql, mustMatch], i) => {
		const a = v1[`f${i}`] ?? 0;
		const b = v2Sql && migrated ? (v2[`f${i}`] ?? 0) : null;
		const bad = migrated && mustMatch && b !== a;
		if (bad) failed++;
		console.log(
			`${label.padEnd(width)}  ${a.toLocaleString("en").padStart(14)}  ${(b === null ? "" : b.toLocaleString("en")).padStart(14)}${bad ? "  MISMATCH" : ""}`,
		);
	});
	if (migrated) {
		console.log(
			failed
				? `\n${failed} figure(s) do not match.`
				: "\nEvery figure that must match does.",
		);
	}
	process.exit(failed ? 1 : 0);
}

main();
