import { countUsers } from "@spantail/db";
import { type Context, Hono } from "hono";

import { createAuth } from "./auth";
import { appBaseUrl } from "./lib/app-base-url";
import { errorResponse } from "./lib/errors";
import { resolveSocialConfig } from "./lib/oauth";
import { retiredV1Api } from "./lib/retired";
import { pickRequestLocale } from "./lib/share-page";
import { registerMcpRoute } from "./mcp";
import { requireAgentIngestEnabled } from "./middleware/agent-ingest";
import { loadAuth } from "./middleware/auth";
import { requestContext } from "./middleware/context";
import { agentSessionIngestRoutes } from "./routes/agent-session-ingest";
import { agentSessionRoutes } from "./routes/agent-sessions";
import { aiAgentRoutes } from "./routes/ai-agents";
import { avatarRoutes } from "./routes/avatars";
import { connectRoutes } from "./routes/connect";
import { connectedAppRoutes } from "./routes/connected-apps";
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
import { oauthAppRoutes } from "./routes/oauth-apps";
import { otlpRoutes } from "./routes/otlp";
import { projectGithubRoutes } from "./routes/project-github";
import { projectRoutes } from "./routes/projects";
import { realtimeRoutes } from "./routes/realtime";
import { reportDiscussionRoutes } from "./routes/report-discussion";
import { reportShareRoutes } from "./routes/report-shares";
import {
	defaultReportTemplateRoutes,
	reportTemplateRoutes,
} from "./routes/report-templates";
import { reportRoutes } from "./routes/reports";
import { searchRoutes } from "./routes/search";
import { shareRoutes } from "./routes/share";
import { tokenRoutes } from "./routes/tokens";
import { userRoutes } from "./routes/users";
import { githubWebhookRoutes } from "./routes/webhooks/github";
import { workEntryLinkRoutes, workEntryRoutes } from "./routes/work-entries";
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

// Better Auth: sign-in, sessions, and the OAuth authorization server.
const authHandler = async (c: Context<AppEnv>) => {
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
		appBaseUrl(c.env, c.req.raw),
	).handler(c.req.raw);
};
// The provider's client-management endpoints are not served: an instance
// admin registers OAuth apps through Spantail's own API (/api/v2/oauth-apps),
// which calls the provider server-side, and nobody registers a client for
// themselves.
const PROVIDER_CLIENT_ENDPOINTS =
	/^\/api\/auth\/oauth2\/(create-client|get-clients?|update-client|delete-client|client\/rotate-secret)$/;
app.on(["GET", "POST"], "/api/auth/*", (c) => {
	if (PROVIDER_CLIENT_ENDPOINTS.test(new URL(c.req.url).pathname)) {
		return c.json({ error: { code: "not_found", message: "Not found" } }, 404);
	}
	return authHandler(c);
});

// OAuth discovery (RFC 9728, RFC 8414): an MCP client finds the authorization
// server from /mcp through these, so they sit at the origin's well-known paths.
// Better Auth's OAuth provider answers them.
for (const path of [
	"/.well-known/oauth-protected-resource",
	"/.well-known/oauth-authorization-server",
]) {
	app.use(path, requestContext);
	app.use(`${path}/*`, requestContext);
	app.on(["GET", "HEAD"], [path, `${path}/*`], authHandler);
}

// Spantail's own API, one versioned path (docs/conventions.md, "One API, one
// path"). Endpoints whose shape an outside spec decides (auth, GitHub, OTLP,
// MCP) and pages people open (share) sit outside it at fixed paths.
const api = new Hono<AppEnv>();
api.use(loadAuth);
// An operator can turn agent capture off for the deployment; listing and
// revoking connected machines stays available.
api.use("/connect/*", requireAgentIngestEnabled);
api.use("/connection/*", requireAgentIngestEnabled);
api.use("/ingest/*", requireAgentIngestEnabled);
api.route("/me", meRoutes);
api.route("/messages", inboxRoutes);
// Before userRoutes, which is instance-admin only; an avatar is readable by
// any signed-in user.
api.route("/users", avatarRoutes);
api.route("/users", userRoutes);
api.route("/invitations", invitationRoutes);
api.route("/instance/github", instanceGithubRoutes);
api.route("/instance/default-report-template", defaultReportTemplateRoutes);
api.route("/instance", instanceRoutes);
api.route("/workspaces", workspaceRoutes);
// Before projectRoutes, which shares the /projects prefix.
api.route("/projects", projectGithubRoutes);
api.route("/projects", projectRoutes);
api.route("/realtime", realtimeRoutes);
api.route("/share-links", reportShareRoutes);
api.route("/report-templates", reportTemplateRoutes);
api.route("/reports", reportRoutes);
// Discussion endpoints (/report-contents/:id/discussion, comments, reactions)
// for the report owner + the Send-to recipients of that content version.
api.route("/report-contents", reportDiscussionRoutes);
// Before workEntryRoutes, whose /:id would otherwise take /links.
api.route("/work-entries", workEntryLinkRoutes);
api.route("/work-entries", githubRoutes);
api.route("/work-entries", workEntryRoutes);
api.route("/search", searchRoutes);
api.route("/tokens", tokenRoutes);
api.route("/agent-sessions", agentSessionRoutes);
api.route("/agents", aiAgentRoutes);
api.route("/connect", connectRoutes);
api.route("/connection", connectionRoutes);
api.route("/ingest-tokens", ingestTokenRoutes);
api.route("/connected-apps", connectedAppRoutes);
api.route("/oauth-apps", oauthAppRoutes);
api.route("/ingest/agent-sessions", agentSessionIngestRoutes);
app.route("/api/v2", api);

// main's V1 API is gone: an old CLI, SDK, or plugin is told to update rather
// than having its V1-shaped requests land on /api/v2.
app.all("/api/v1", retiredV1Api);
app.all("/api/v1/*", retiredV1Api);

// OTLP/HTTP: the OpenTelemetry spec decides the /v1/logs and /v1/metrics
// paths an exporter appends to its endpoint, so it sits outside the API
// version, where a new API version never moves every machine's settings.
const otlp = new Hono<AppEnv>();
otlp.use(loadAuth);
otlp.use(requireAgentIngestEnabled);
otlp.route("/", otlpRoutes);
app.route("/api/otlp", otlp);

// Development-only email outbox viewer (404s in production).
app.route("/api/dev/mail", devMailRoutes);

// GitHub App surfaces: the signed webhook receiver and the browser redirect
// flows (manifest setup callback, Connect GitHub). Authenticated per-route,
// not by the /api/v2 middleware chain.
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
// produce an unroutable "//api/v2/…" or "//mcp". Hono matches the route once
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
