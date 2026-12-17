import { env } from "cloudflare:workers";

/** What the requests sent through a metered D1 cost it. */
export interface D1Usage {
	/** D1 counts a whole `batch()` as one query. */
	queries: number;
	rowsRead: number;
	rowsWritten: number;
}

/**
 * The test database, wrapped to count the queries and rows Cloudflare limits
 * and bills.
 */
export function meteredD1(): { db: D1Database; usage: D1Usage } {
	const usage: D1Usage = { queries: 0, rowsRead: 0, rowsWritten: 0 };
	const add = (result: D1Result) => {
		usage.rowsRead += result.meta.rows_read;
		usage.rowsWritten += result.meta.rows_written;
	};
	const inner = new WeakMap<object, D1PreparedStatement>();
	const wrap = (stmt: D1PreparedStatement): D1PreparedStatement => {
		const all = async () => {
			usage.queries += 1;
			const result = await stmt.all();
			add(result);
			return result;
		};
		const wrapped = {
			bind: (...values: unknown[]) => wrap(stmt.bind(...values)),
			all,
			run: all,
			first: async () => (await all()).results[0] ?? null,
			// `raw()` reports no row counts, so read through `all()`.
			raw: async () =>
				(await all()).results.map((row) => Object.values(row as object)),
		} as unknown as D1PreparedStatement;
		inner.set(wrapped, stmt);
		return wrapped;
	};
	const db = {
		prepare: (query: string) => wrap(env.DB.prepare(query)),
		batch: async (stmts: D1PreparedStatement[]) => {
			usage.queries += 1;
			const results = await env.DB.batch(
				stmts.map((s) => inner.get(s) as D1PreparedStatement),
			);
			for (const result of results) add(result);
			return results;
		},
	} as unknown as D1Database;
	return { db, usage };
}
