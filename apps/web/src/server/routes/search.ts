import { searchQuerySchema } from "@spantail/core";
import { searchReports, searchWorkEntries, withGithubRefs } from "@spantail/db";
import { Hono } from "hono";

import {
	credentialSelectionRef,
	listVisibleWorkspaces,
	resolveEntryAccessForWorkspaces,
} from "../lib/permissions";
import { validate } from "../lib/validate";
import { requireScope } from "../middleware/auth";
import type { AppEnv } from "../types";

/**
 * Global top-bar search. Lexical (LIKE) match across the caller's visible work
 * entries and own reports, grouped by type. Work-entry results are bounded to
 * visible workspaces and refined by the project ACL; report results are
 * owner-scoped. See packages/db/src/queries/search.ts for the predicates.
 */
export const searchRoutes = new Hono<AppEnv>().get("/", async (c) => {
	const auth = requireScope(c, "read");
	const { user } = auth;
	const { q } = validate(searchQuerySchema, c.req.query());

	const workspaces = await listVisibleWorkspaces(c.var.db, auth);
	const workspaceIds = workspaces.map((w) => w.id);
	const access = resolveEntryAccessForWorkspaces(c, workspaces);

	const [workEntries, reports] = await Promise.all([
		searchWorkEntries(c.var.db, {
			term: q,
			workspaceIds,
			access,
		}),
		searchReports(c.var.db, {
			term: q,
			ownerUserId: user.id,
			selection: credentialSelectionRef(auth),
		}),
	]);

	return c.json({
		workEntries: await withGithubRefs(c.var.db, workEntries),
		reports,
	});
});
