import { countUsers } from "@spantail/db";
import { Hono } from "hono";

import { createAuth } from "./auth";
import { errorResponse } from "./lib/errors";
import { resolveSocialConfig } from "./lib/oauth";
import { retiredV1Agents } from "./lib/retired";
import { pickRequestLocale } from "./lib/share-page";
import { registerMcpRoute } from "./mcp";
import { requireAgentIngestEnabled } from "./middleware/agent-ingest";
import { loadAuth } from "./middleware/auth";
import { requestContext } from "./middleware/context";
import { agentActivityRoutes } from "./routes/agent-activity";
import { agentEntryRoutes } from "./routes/agent-entries";
import { agentSessionIngestRoutes } from "./routes/agent-session-ingest";
import { agentSessionRoutes } from "./routes/agent-sessions";
import { aiAgentRoutes } from "./routes/ai-agents";
import { avatarRoutes } from "./routes/avatars";
import { connectRoutes } from "./routes/connect";
import { connectionRoutes } from "./routes/connection";
import { devMailRoutes } from "./routes/dev-mail";
import { githubRoutes } from "./routes/github";
import { githubConnectRoutes } from "./routes/github-connect";
import { inboxRoutes } from "./routes/inbox";
import { ingestTokenRoutes } from "./routes/ingest-tokens";
import { instanceRoutes } from "./routes/instance";
import { instanceGithubRoutes } from "./routes/instance-github";
import { invitationRoutes } from "./routes/invitations";
import { meRoutes } from "./routes/me";
import { otlpRoutes } from "./routes/otlp";
import { projectGithubRoutes } from "./routes/project-github";
import { projectRoutes } from "./routes/projects";
import { realtimeRoutes } from "./routes/realtime";
import { reportDiscussionRoutes } from "./routes/report-discussion";
import { reportShareRoutes } from "./routes/report-shares";
import { reportTemplateRoutes } from "./routes/report-templates";
import { reportRoutes } from "./routes/reports";
import { searchRoutes } from "./routes/search";
import { shareRoutes } from "./routes/share";
import { tokenRoutes } from "./routes/tokens";
import { userRoutes } from "./routes/users";
import { githubWebhookRoutes } from "./routes/webhooks/github";
import { workEntryRoutes, workEntryV2Routes } from "./routes/work-entries";
import { workspaceRoutes } from "./routes/workspaces";
import type { AppEnv } from "./types";

const app = new Hono<AppEnv>();

app.onError((error, c) => errorResponse(c, error));
app.notFound((c) =>
	c.json({ error: { code: "not_found", message: "Not found" } }, 404),
);

app.get("/api/health", (c) => c.json({ status: "ok" }));

// Stamp every API response with the running instance version. The SPA compares
// it against its own build-time __APP_VERSION__ and, on a mismatch (an old
// cached bundle talking to a freshly deployed Worker), prompts a reload. Riding
// on responses the client already makes means no extra request is needed, and
// stamping public responses too lets the banner work even before login. The
// version is not secret — it's compile-time baked into the public SPA bundle
// served to everyone — so exposing it in this header discloses nothing new. Set
// before next() so Hono carries the header onto whatever the handler returns —
// JSON, a streamed Response, or an onError response — rather than missing
// streamed/thrown paths.
app.use("/api/*", async (c, next) => {
	c.header("x-spantail-version", __APP_VERSION__);
	await next();
});

app.use("/api/*", requestContext);

app.on(["GET", "POST"], "/api/auth/*", async (c) => {
	// Onboarding is admin-driven (invitations / direct create), so public
	// sign-up is closed once the bootstrap admin (the first user) exists.
	const url = new URL(c.req.url);
	if (
		c.req.method === "POST" &&
		url.pathname === "/api/auth/sign-up/email" &&
		(await countUsers(c.var.db)) > 0
	) {
		return c.json(
			{
				error: {
					code: "forbidden",
					message:
						"Public sign-up is disabled; ask an instance admin for an invitation",
				},
			},
			403,
		);
	}
	const social = await resolveSocialConfig(c.env, c.var.db);
	// Pass the request locale so a bootstrap sign-up seeds the starter catalog in
	// the first admin's language.
	return createAuth(
		c.env,
		c.var.db,
		c.executionCtx,
		social,
		pickRequestLocale(c),
	).handler(c.req.raw);
});

const v1 = new Hono<AppEnv>();
v1.use(loadAuth);
v1.route("/me", meRoutes);
v1.route("/avatars", avatarRoutes);
v1.route("/inbox", inboxRoutes);
v1.route("/users", userRoutes);
v1.route("/invitations", invitationRoutes);
v1.route("/instance/github", instanceGithubRoutes);
v1.route("/instance", instanceRoutes);
v1.route("/github", githubRoutes);
v1.route("/workspaces", workspaceRoutes);
v1.route("/projects", projectRoutes);
v1.route("/realtime", realtimeRoutes);
v1.route("/report-shares", reportShareRoutes);
v1.route("/report-templates", reportTemplateRoutes);
v1.route("/reports", reportRoutes);
// Discussion endpoints (/report-contents/:id/discussion, comments, reactions)
// for the report owner + the Send-to recipients of that content version.
v1.route("/report-contents", reportDiscussionRoutes);
v1.route("/work-entries", workEntryRoutes);
v1.route("/search", searchRoutes);
// V1 agent registration, agent access tokens and ingest are retired; the V1
// sessions stay readable until their readers move to /api/v2.
v1.all("/agents", retiredV1Agents);
v1.all("/agents/*", retiredV1Agents);
v1.all("/agent-events", retiredV1Agents);
v1.all("/agent-events/*", retiredV1Agents);
v1.post("/agent-entries", retiredV1Agents);
v1.post("/agent-entries/delete", retiredV1Agents);
v1.route("/agent-entries", agentEntryRoutes);
v1.route("/tokens", tokenRoutes);

app.route("/api/v1", v1);

// V2 agent-activity API, served alongside /api/v1 (see docs/conventions.md,
// "V2 ships /api/v2 alongside /api/v1"). It shares /api/v1's auth middleware,
// the app-wide error handler and not-found shape, and the per-route rate-limit
// middleware; each V2 feature mounts its routes here.
const v2 = new Hono<AppEnv>();
v2.use(loadAuth);
// An operator can turn agent capture off for the deployment; listing and
// revoking connected machines stays available.
v2.use("/connect/*", requireAgentIngestEnabled);
v2.use("/connection/*", requireAgentIngestEnabled);
v2.use("/otlp/*", requireAgentIngestEnabled);
v2.route("/agent-sessions", agentSessionRoutes);
v2.route("/agent-activity", agentActivityRoutes);
v2.route("/agents", aiAgentRoutes);
v2.use("/ingest/*", requireAgentIngestEnabled);
v2.route("/connect", connectRoutes);
v2.route("/connection", connectionRoutes);
v2.route("/ingest-tokens", ingestTokenRoutes);
v2.route("/work-entries", workEntryV2Routes);
v2.route("/projects", projectGithubRoutes);
v2.route("/otlp", otlpRoutes);
v2.route("/ingest/agent-sessions", agentSessionIngestRoutes);
app.route("/api/v2", v2);

// Development-only email outbox viewer (404s in production).
app.route("/api/dev/mail", devMailRoutes);

// GitHub App surfaces: the signed webhook receiver and the browser redirect
// flows (manifest setup callback, Connect GitHub). Authenticated per-route,
// not by the /api/v1 and /api/v2 middleware chains.
const github = new Hono<AppEnv>();
github.route("/webhook", githubWebhookRoutes);
github.route("/", githubConnectRoutes);
app.route("/api/github", github);

// Public share views: unauthenticated HTML, outside /api.
app.use("/share/*", requestContext);
app.route("/share", shareRoutes);

// Registered last; closes over the finished app for loopback API calls.
registerMcpRoute(app);

// Collapse duplicate slashes in the request path before Hono routes so a
// trailing slash on a configured base URL (e.g. the plugin's apiUrl) can't
// produce an unroutable "//api/v1/…" or "//mcp". Hono matches the route once
// from the incoming URL, so a middleware rewrite can't re-route a doubled-slash
// path — the normalization has to sit in front of app.fetch. Only the pathname
// is touched (query and everything else are preserved), and only a request that
// actually contains a doubled slash pays the reconstruction cost.
export default {
	fetch(request, env, ctx) {
		const url = new URL(request.url);
		if (url.pathname.includes("//")) {
			url.pathname = url.pathname.replace(/\/{2,}/g, "/");
			request = new Request(url, request);
		}
		return app.fetch(request, env, ctx);
	},
} satisfies ExportedHandler<Env>;

// The realtime fan-out Durable Object; wrangler resolves it from this export.
export { UserHub } from "./realtime/user-hub";
