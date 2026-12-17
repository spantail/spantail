# Security threat model

This is the canonical reference for the **security properties and standing threats
specific to Spantail** — the ones that fall out of what Spantail *is* (a self-hostable,
open-source work-observability platform that captures AI-agent activity) rather than from
generic web or supply-chain concerns. It records the invariants contributors must preserve
and the trade-offs that are deliberate, so neither is mistaken for a bug.

It is a companion to [`permissions.md`](./permissions.md) (who may read and write each
resource) and [`data-model.md`](./data-model.md) (the entities and how they relate); the
architecture invariants in [`conventions.md`](./conventions.md) come first. Where a rule
already lives in one of those, this doc summarizes and links rather than restating it.

Enforcement is server-side. The REST API (`/api/v2`) and the MCP endpoint are the gate
for every client — the Web SPA, CLI, and MCP are all clients of that API, so **never trust
the client**. The public `/share/:token` page is itself a server-rendered surface in
`apps/web`, not an API client. Route handlers in `apps/web/src/server` enforce the
properties below (authentication, scoping, response hardening), calling the shared
validation and domain logic that lives in `apps/web/src/core` / `apps/web/src/db`.

## 1. Ingested data is untrusted input

The accuracy of the captured data **is the product**, and the write path is the primary
attack surface: agents ingest through long-lived, write-only **ingest tokens** that live on
developer machines and servers, so token leakage is a realistic threat. Treat every ingested
field as hostile — on every ingest path: the REST ingest API and the **OTLP endpoint**.

Standing rules:

- **Bound every field.** String lengths, numeric ranges, array sizes, and timestamps all
  carry explicit limits, defined once in `apps/web/src/core` so web/CLI/MCP enforce them
  identically. A value with no plausible ceiling (a duration, a date) is a bug.
- **Rate-limit and quota the write path.** Ingestion endpoints must not let one token
  exhaust D1 or inflate the operator's storage/cost. Today a per-credential rate limit
  (`INGEST_RATE_LIMITER`) guards every ingest route; there is no storage quota yet.
  Signing in on a device is open to every user of an instance, so where anyone can sign up (a
  public demo), the operator turns agent capture off for the whole deployment with
  `AGENT_INGEST_ENABLED=false`: signing in, the sign-in check, and every agent ingest
  route then answer 403 and store nothing.
- **Validate, don't just format-check.** ISO-8601 shape is not a date-range check;
  `min(0)` is not an upper bound.
- **Schema-on-read payloads are still bounded on write.** Fields stored near-verbatim and
  read later (an event's `attributes`, a session's references and AI provider account
  facts) are checked when they are received — type, size, count, and length — and what does not
  fit is not stored. Reads rely on that check and do not repeat it. Unsupported *shapes* (an
  array, nesting deeper than the readers consume) are stripped rather than rejected — an upstream
  format change must not silently kill ingest, whose clients drop failures without surfacing them.
- **Bound the request, not just its fields.** Ingest routes cap the body size and answer 413
  above it, so no per-field cap has to hold the line alone.

- **The OTLP endpoint is the same untrusted input.** OpenTelemetry payloads get the same
  authentication, body cap, field bounds, and rate limit as any other ingest route, and the
  server maps agent-specific attribute names to Spantail's vocabulary instead of storing
  payloads as they arrive. It keeps only an allowlist of known metadata attributes. Content
  that reaches it is **dropped, never stored** (§2) — whether an agent was configured to export
  prompts or tool output, or exports some by default: Codex sends each tool call's arguments
  (the shell command) and the start of its output in clear unless told otherwise.
- **Claimed values never decide who.** The account id or email an agent reports, a claimed bot
  name, and a claimed workspace never decide which user a session belongs to: that comes from
  the ingest token alone — always the user who signed in on the device. A reported account only
  tells which of that user's agents ran the session.
  Deciding the user from a claimed value would let anyone write activity as someone else.
- **A claimed repository is not proof of membership.** The repository URL a client reports is
  just a claim, so placing a session by it is always bounded by the user's live membership; a
  session that fails the check goes to Other rather than into that workspace. Like the
  remotes the GitHub integration receives (§9), it is normalized server-side to the repository's
  host and path — dropping userinfo (`https://user:token@…`), query, and fragment, any of which
  can carry a credential — before it is matched or stored.

An ingest token is write-only — it cannot read anything — but that only governs what a leak
exposes, not *what* the holder may write. A leaked token allows writing agent activity as that
user, into workspaces they are a member of or into Other.

The bounds above are what protect the data itself. When a device is lost or stolen, its user
revokes it on the signed-in devices list: both of its tokens stop working at once, and every
session that began on it keeps a reference to it, so those sessions can be found and deleted
afterwards. What it added to a session begun on another device is not found this way.

**Keep the ingest token out of agent settings files.** Agent user settings
(`~/.claude/settings.json`, Codex's `config.toml`) are often synced or published as dotfiles. So
signing in on a device does not write the token there by default: the agent runs the Spantail CLI
as its header helper to obtain the authorization header, so the token stays with the CLI. A
static header with the token in plain text is written only where no CLI is
available (CI, for example) — there, keep the settings file out of anything shared. See
[`data-model.md`](./data-model.md#ingest-paths-and-who-a-session-belongs-to).

**Keep the device API token out of the agents' path.** A signed-in device also holds a device
API token, which the CLI uses to read and write as its user (commands and `spantail mcp`). It is
a separate credential precisely so that a credential that can read the user's data never travels
where the ingest token goes: it is never written into agent settings, never returned by the
header helper (`spantail otel-headers`), never sent to the OTLP or ingest endpoints, and never
used by the hooks, which run inside cloned, untrusted repositories. It stays in the CLI's own
sign-in file (mode `0600`), and its reach is bounded: the scopes ticked when the sign-in was
allowed (`admin` never by default), the workspaces and projects its access selects, no
session-only endpoint (it cannot manage devices or tokens, or allow a sign-in), and
not the remote MCP endpoint (`/mcp`), which only OAuth clients reach.

The same stance applies on the client: the hooks (`spantail hook`) read per-repository
attribution from `.spantail/config(.local).json`, and a cloned repository is untrusted
input. Such a link file is an explicit destination that overrides the
linked repository, so it may only supply `workspaceId` and `projectId` — never a server address or
tokens, which would let a committed config redirect activity (ingest token included) to an
attacker's server. The server address and the token come only from the CLI's own sign-in.
The hooks enforce the allowlist in `packages/cli/src/hook/local-facts.ts`, and the server
still validates the ids against the token owner's memberships.

What the hooks remember on the device (how far each session was sent, and why the last send failed)
sits beside the CLI's sign-in file, with the same permissions, never in the repository. It holds ids,
counts, times, and the error message only — no title, conversation text, or token — and is deleted
on signing in and out.

## 2. Captured agent activity may contain sensitive content

Spantail records AI-agent activity as metadata — session titles, references, and
quantities, never conversation text or code — and human work as free text, so titles,
notes, and work-entry descriptions can contain **secrets, source-code fragments, or PII** — an
agent may put an API key into a session name without anyone intending it.
A session's branches, references, and repository URL are metadata, not transcript content, but not
innocuous either: a branch name or repository URL can reveal internal project names or customer
identifiers, and they fan out with everything else.

That content flows downstream: ingest → reports (Liquid → Markdown) → public share links →
Send-to deliveries. The standing rule is to treat captured content as potentially
secret-bearing along that entire path:

- Never forward raw captured content to an external sink (application logs, analytics, a
  third-party LLM) where it could leak or be retained.
- Operator guidance: do not emit secrets into agent logs; captured content is stored and
  may be shared.
- Any redaction / secret-detection belongs at the client (CLI/MCP) or at ingest, not after
  the data has already fanned out.

**Session titles are recorded by default** (see
[`data-model.md`](./data-model.md#quantities-title-and-references)). Without one, a session on
a timeline or in a report is just quantities and a branch name. The trade-off: a title can
contain confidential details or personal data, and it can reach a shared report or a public
share link without the user noticing. The user can turn titles off (an account preference that ingest enforces, so a title
reported while it is off is dropped on arrival), and a title is visible
only to whoever can see its session. The rest of the line holds: conversation text, tool input
and output, multi-line summaries, and source code are never ingested.

**Activity in Other brings private repository facts to the server.** Sessions whose
destination cannot be resolved are not rejected but kept in Other, so every session on a
signed-in device reaches the server — including ones in private or another organization's
repositories. What arrives is the repository URL, the branch name, references, token counts, agent
time, the AI provider account's facts, and the title — never conversation text or code. Two controls
bound this: a repository can be excluded on the client, so its sessions are never sent on any path
(OTel, hooks, or the re-read) — for Claude Code only; Codex ignores a repository's telemetry
settings, so its sessions cannot be excluded per repository — and activity in Other is visible only
to its user — not even to admins — and appears in no workspace's aggregates or reports.

## 3. Report templates and rendered output are untrusted

Report templates are user input and their rendered output is shown to humans. The
rendering invariants are defined in [`conventions.md`](./conventions.md) ("Report templates are
user input"); in summary:

- LiquidJS runs with safety settings: own-property access only, strict filters,
  parse/render/memory limits, `include`/`render`/`layout`/`block` tags disabled, and interpolated
  values HTML-escaped on output (`apps/web/src/core/report-engine.ts`).
- Rendered Markdown is displayed with **no raw-HTML passthrough** — the SPA uses
  `react-markdown` without `rehype-raw`, and the server twin
  (`apps/web/src/server/lib/markdown.ts`) drops raw HTML and adds `rehype-sanitize` as
  defense in depth.

## 4. Sharing is a capability-URL model

A public report share is reachable by **knowing its token** — there is no signed-in
session behind it. That makes the token a bearer secret and sets a checklist that every
new public surface must satisfy:

- High-entropy, non-guessable, non-enumerable token; unknown/revoked/expired all collapse
  to a byte-identical 404 (no existence leak).
- Response hardening: `noindex`, `no-store`, `Referrer-Policy: no-referrer`, and a
  restrictive CSP, so the content is never indexed or cached and the token never leaks via
  `Referer`.
- Revocable and expirable; optional passcode gate.
- Only the intended version body is exposed — a share references one immutable
  `report_content` version, and the machine-readable front-matter (filters, ids,
  provenance) is stripped before it is rendered.

Send-to deliveries and owner-minted public shares enforce an ACL computed from the report's
**frozen** snapshot. Both require the owner to still cover the frozen workspace scope
(`snapshotWorkspaceIds`) to disseminate. Send-to additionally bounds the recipient: they must be a
member of the snapshot's rendered workspaces and able to read every project in it
(`snapshotProjectIds`) — a public link has no recipient identity, so only the owner-side check
applies. Both are checked at send/share time against the frozen sets, not the stored filter (empty
for instance scope) or live memberships, so there is no live/stored drift. See
[`permissions.md`](./permissions.md) for the full matrix.

There is a **second mint path**: a Send-to recipient may re-share their received copy from the
Messages view (the email model — the delivered version is theirs, and they can already download
or print it). That mint deliberately re-checks no workspace membership; the sender's recipient
validation at send time is the dissemination gate, and the resulting link serves exactly the
delivered version. Each link is managed only by its creator; revocation remains the containment
tool for both paths.

## 5. Snapshots are point-in-time and intentionally not re-filtered

A report snapshot captures exactly what its author could see when it was generated, and
persisted content is **not re-filtered against live entries on later reads** — see
[`permissions.md`](./permissions.md). The deliberate consequence differs by surface:

- The **owner** reading their own report (`GET /api/v2/reports/:id`) still has workspace
  membership re-checked against the snapshot's **frozen render scope**
  (`snapshotWorkspaceIds`, falling back to `filters.workspaceIds` on legacy rows), so losing
  **workspace** membership revokes access. This holds for instance scope too: it stores an empty
  `filters.workspaceIds`, but the gate uses the frozen scope, so a cross-user snapshot (not
  own-only) is never left ungated. Losing only a **project** ACL (while remaining a workspace
  member) does not — the snapshot still shows the projects the author could read at render time.
- A **public share** (`/share/:token`) or a **Send-to delivery** is reached by capability
  token / recipient identity, with no live membership check, so an already-shared or
  delivered copy stays viewable even after the author or recipient loses access.

This is a usability-vs-exposure trade-off, not a leak: a saved link must not break
unpredictably, and the stored snapshot is disconnected from live access control.
Contributors must not "fix" it by re-filtering stored content, and operators should know to
**revoke existing shares** when membership changes if the historical content is sensitive.
(For the owner's report-screen path, creating *new* shares after access loss is correctly
blocked; a delivery recipient retains re-share capability over their received copy like any
email recipient — see §4. Revoking is always allowed.)

## 6. Authorization scoping (summary)

The access model is owned by [`permissions.md`](./permissions.md); its security-relevant
invariants:

- Every read of **workspace- or user-scoped** data is gated by membership or ownership, and
  project-assigned data is further gated by **project ACL** (`entryAccessCondition`). No code path
  fetches such a resource by id without that check. The exceptions are deliberate and carry no
  workspace dimension: report templates are instance-scoped and readable by any signed-in user, and
  an avatar is fetched by user id with no membership check.
- Cross-scope report filters are validated against the **union of the caller's
  workspaces**; a workspace admin cannot read a multi-workspace report (instance-admin
  only).
- Privilege boundaries hold in one direction: a workspace admin has no path to
  instance-admin, and workspace member management cannot escalate to it.

## 7. Tokens and accounts

- There are **no personal API tokens** (#403): no credential is created on the web to be pasted
  elsewhere, so none sits in a script, a chat, or a settings file by copy-paste. Ingest tokens,
  device API tokens, and OAuth tokens are **hashed at rest**, scoped (ingest tokens are write-only;
  a device API token or OAuth grant holds only the scopes its user ticked), limited to the
  workspaces and projects its user selected when that is narrower than everything
  ([access](./permissions.md#credential-access)), and revocable. The access is checked on every
  request, and narrowing it in Settings applies at once. An environment token can expire, and an
  OAuth access token lasts an hour; a signed-in device's tokens do not — they live on a device where
  agents and the CLI use them unattended, so their user revokes the device instead (one revoke
  stops both), and the signed-in devices list shows when each was last used to spot one that
  should not be. A **share token is stored in plaintext** on
  purpose: a leaked database already exposes the rendered Markdown the token would unlock, so
  hashing it would protect nothing, while plaintext lets the UI show the link again after
  creation. A share passcode, which does guard something the database does not already hold, is
  PBKDF2-hashed.
- **Signing in on a device is Spantail's own flow with a short code, not OAuth.** The client never
  sees a password or a session: it shows a short code, the user allows it at `/connect` in a signed-in browser
  session, and the client then receives the device's ingest token and device API token once.
  The page says what the device gets — sending agent activity, and acting as the user
  from the CLI and its local MCP server with the scopes and access the user chooses there — since
  allowing grants both. The risk of this flow is consent
  phishing — someone starting a request and talking a user into allowing it — so the
  page names the device and the code and asks the user to allow only a code shown in their
  own terminal. A request expires after 10 minutes; only the device code's hash is stored, the
  tokens are minted when the allowed request is consumed (never stored in plaintext), and the
  unauthenticated start and poll calls are rate-limited per client address.
- **Remote MCP clients sign in through Spantail's OAuth authorization server**, which follows the
  specifications listed once, in the API reference's
  [Standards](https://docs.spantail.com/api/authentication/#standards). The client identifies
  itself with a Client ID Metadata Document, and the user allows it on a consent
  screen that names the client, the host it identified itself from, and the scopes it asks for —
  the same consent-phishing risk as device sign-in, so the screen asks the user to allow only apps
  they trust, and `admin` is never ticked by default. The user also chooses the grant's access
  there. The provider inserts the grant before Spantail records that choice, so a new grant
  defaults to reaching nothing (fail-closed) until the choice is written. Fetching a client's metadata document is a
  server-side request to a URL the client chose: the CIMD plugin rejects non-public hosts, limits
  size and time, and refuses redirects, and Spantail's Workers transport is HTTPS-only and never
  follows a redirect; Workers' outbound fetch cannot reach private networks, which covers the DNS
  pinning Workers cannot do. Dynamic client registration is off, so nobody can register clients.
  Access tokens are **opaque and hashed at rest**, bound to the resource they were issued for,
  and checked on **every request against the user's grant**: revoking an allowed app
  deletes the grant and every token under it, so it stops at once rather than when a token
  expires. Refresh tokens rotate and are hashed too.
- **OAuth apps for the REST API are registered only by an instance admin**, through Spantail's own
  session-only admin API; the provider's client-management endpoints are not served, so nobody
  registers a client for themselves, and dynamic registration stays off. An app's tokens are bound
  to `/api/v2` alone (its resource link to `/mcp` is replaced at registration) and pass the same
  per-request grant check, so revoking the app, deleting the app (which deletes every grant,
  token, and pending device authorization of it in one batch), or disabling the user stops them at
  once. A server app's secret is shown once and stored encrypted with the instance secret (the
  provider refuses hashed secrets when it issues opaque tokens); issuing a new one replaces it at
  once. A script app uses the device authorization grant, which carries the same phishing risk as
  device sign-in: only a registered script app can start one (a hook refuses any other client,
  so an MCP client's metadata document cannot claim the grant), a code lives 10 minutes, the
  verification page (`/device`) shows the app's name and scopes and asks the person to allow
  only an app they started, and the person can allow fewer scopes than the app asked for — allowing
  it narrows the authorization and records the grant before its status turns `approved`.
- A **disabled account is locked out at every auth path** — session, OAuth access token,
  ingest token, device API token, and MCP —
  not just on next sign-in.
- Auth responses **do not leak account existence** (uniform errors; password-reset
  delivery is deferred so response timing does not reveal whether an account exists), and
  the API returns structured JSON errors with no stack traces.
- The bootstrap admin is the first email/password sign-up; public sign-up closes
  immediately afterward, and Google / GitHub sign-in is unavailable until an admin exists — so there
  is no window to claim admin on a fresh instance.
- **Password sign-in off is enforced on the server**, not only hidden: password sign-in, reset
  (request and completion), change, and accepting an invitation with a password are all refused.
  Stored hashes are kept for when it is turned back on, and existing sessions stay. The one
  exception is an instance with no usable provider, where passwords work so it can be recovered
  (see [`permissions.md`](./permissions.md)): anyone able to remove the OAuth credentials already
  controls the deployment.
- A user an admin adds while password sign-in is off has no credential at all. Their first Google or
  GitHub sign-in links by email, only when the provider has verified it.
- The realtime WebSocket (`GET /api/v2/realtime`) is **session-only and same-origin**. A
  WebSocket handshake is not subject to CORS, so the route rejects an upgrade whose `Origin` is
  not the instance's own; otherwise a page on another site could open the socket with the
  user's cookie. Signals carry no data (clients re-fetch through the authorized REST API), and
  the hub closes a socket that sends anything but the heartbeat `ping`.

## 8. Self-hosting: secure defaults, fail closed

Spantail is operated by self-hosters who are not security specialists, so an insecure
default is an insecure deployment. The rule is **fail closed**:

- Critical secrets (e.g. the session-signing secret) must be validated before they are relied on —
  a Worker has no startup hook, so the check runs on the auth path itself. A missing, empty, or
  too-short (`< 32` chars) value throws rather than silently degrading to forgeable sessions.
- Optional integrations (OAuth providers, email) stay disabled unless fully configured —
  no half-configured surface is exposed.
- `wrangler.jsonc` carries only non-secret ids; secrets come from `wrangler secret` /
  `.dev.vars` (gitignored), never the repo.
- Defense in depth for that last rule on a public/forkable repo (both free on public
  repositories): enable **GitHub secret scanning** (detects credentials already present in
  the repo and its history) and **push protection** (blocks a recognized secret from being
  pushed in the first place), and register a custom pattern for Spantail's own token formats
  — `spantail_(uit|dat|oat|ort|ocs)_[A-Za-z0-9_-]{32,}` (prefixes in `apps/web/src/core/pat.ts`) — so a
  leaked instance token is caught. This guards the *repository*, a distinct surface from the
  *captured runtime content* in §2.

## 9. GitHub integration: untrusted webhooks, stored credentials, comment replies

The BYO GitHub App adds three surfaces with distinct threats:

**Webhook input is untrusted until the HMAC verifies.** `POST /api/github/webhook` rejects
shapeless requests *before* it buffers anything: a missing or malformed `X-Hub-Signature-256`
header gets 401, and a `Content-Length` above the cap gets 413 — so a forged header on a huge
body never costs the Worker the buffer. Only then does it read the raw bytes and verify the
signature (HMAC-SHA256 with the stored webhook secret, constant-time compare), answering 401
on mismatch. JSON is parsed last, never before the HMAC passes. Everything in
a verified payload is still *GitHub-mediated user input*:
command parsing is strictly deterministic (`apps/web/src/core/github/command.ts` — no
inference over comment text), and reply templates never echo attacker-controlled input
beyond bounded, validated fragments. The webhook is not an ingest path for agent activity:
activity not tied to a user is not captured. Whether the App picks up the results of
environments that cannot hold a token is decided in #320.

**App credentials live in D1, encrypted at rest.** The Manifest conversion delivers the
App's private key, webhook secret, and OAuth client secret at runtime, so they cannot be
environment secrets. They are stored AES-256-GCM encrypted with a key derived (HKDF) from
`BETTER_AUTH_SECRET` — a database dump alone does not disclose them; the trust anchor
remains the environment secret, which is already fail-closed (§8). Secrets are never
returned by any API; only display metadata (slug, owner, App id) is readable.

**Comment replies must not make an OSS repo a spam surface, nor let outsiders probe.**
Commands execute only for identity-linked workspace members (the link is created via the
App's user-authorization OAuth flow — verified account ownership, keyed by the immutable
numeric GitHub user id, never the mutable login). Feedback replies (onboarding, errors)
go only to commenters whose `author_association` is OWNER/MEMBER/COLLABORATOR; everyone
else gets no reaction at all. Bot comments (including the App's own replies) never
trigger commands. The redirect flows (manifest setup, connect) are CSRF-bound by a
signed, purpose-scoped, expiring state that must match both the `state` query param and
an HttpOnly cookie. On the log-work path, client-sent git remote URLs may embed credentials
(`https://user:token@…`): they are normalized server-side (userinfo stripped) and never
persisted — only the matched `owner/repo` full name is stored.

## Related

- [`permissions.md`](./permissions.md) — who can read and write each resource (the access
  model).
- [`data-model.md`](./data-model.md) — the entities and how they relate.
- [`conventions.md`](./conventions.md) — architecture invariants, including the report-template
  rendering rules.
