# Permissions & resource visibility

This is the canonical reference for **who can read and write each resource** in
Spantail. It defines the model the implementation follows. A few deliberate
refinements are called out under [Intentional deviations](#intentional-deviations) so
they are not mistaken for divergence.

For the entities this model governs — what they are and how they relate — see
[`data-model.md`](./data-model.md).

Business logic lives in `apps/web/src/core` and `apps/web/src/db`; the REST API (`/api/v2`) is the only
enforcement point. The Web SPA, CLI, and MCP are all clients of that API. The Web UI
intentionally exposes only a usability-driven subset of what the API allows — **the API and
MCP are not constrained by the UI and follow this spec directly** (the "Web is minimal; the API is
complete" invariant in [`conventions.md`](./conventions.md#architecture-invariants)).

## Roles

| Role | Where it lives | Meaning |
|---|---|---|
| Instance admin | `user.isAdmin` (`apps/web/src/db/schema/auth.ts`) | System-wide super admin. |
| Template author | `user.canManageTemplates` | May author instance-wide report templates without being an instance admin. |
| Workspace owner | `workspace_members.role = "owner"` | Workspace creator. Same powers as workspace admin, but cannot be removed. The only workspace role that can **delete** the workspace. |
| Workspace admin | `workspace_members.role = "admin"` | Manages a workspace and its resources/settings. |
| Workspace member | `workspace_members.role = "member"` | Belongs to a workspace. |
| Project member | `project_members` (`apps/web/src/db/schema/domain.ts`) | Belongs to a specific project. Binary membership (no per-project role), managed by workspace admins. |
| Self | the resource's owner (`userId` / `ownerUserId`) | The user who owns a user-scoped resource. |
| Allowed app | an OAuth access token issued to a client the user allowed on the consent screen (an MCP client, or an OAuth app an instance admin registered) | Acts **as that user**, within the scopes both the token and the user's current grant carry (`read` / `write` / `admin`) and the grant's [access](#credential-access). It is accepted only on the resource it was issued for — a token for `/mcp` works on `/mcp` and on the API calls `/mcp` makes in-process for its tools, never on `/api/v2` directly, and an OAuth app's token, bound to `/api/v2`, works there and never on `/mcp` — and only while the grant exists and the user is enabled. Like every token it cannot manage credentials (session-only routes reject it). |
| Device API token | a signed-in device's second credential, issued together with its ingest token and revoked with it | Acts as the device's user for the CLI and its stdio MCP server, within the user's own permissions, the scopes ticked when the sign-in was allowed (`read` / `write` / `admin`), and the device's [access](#credential-access). Like every token, it cannot reach session-only endpoints: it cannot manage devices or allow a sign-in. It is not accepted on the remote `/mcp` endpoint. |
| Ingest token | a user's ingest token, issued when they sign in on a device, or issued by them in Settings for an environment where nobody can sign in (an environment token, which may expire) | Write-only **ingest** of agent activity as that user: every session it carries has that user, and no claimed value can remove it. The server resolves each session's destination and places it only in a workspace the user is a live member of; otherwise the session goes to Other. It reads nothing. |

Workspace roles are ranked `member < admin < owner` (`apps/web/src/server/lib/permissions.ts`).
"Workspace admin" in this document means **owner or admin** unless stated otherwise.
An **instance admin satisfies any workspace-role requirement** regardless of whether (or with
what role) they happen to be a member — the admin bypass (Principle 1) is not demoted by an
incidental `member` row.

A member's role is fixed when they are added (`POST /api/v2/workspaces/:id/members`): there is no
role-change route, so a member can only be removed and re-added at another role. **Creating a
workspace is instance-admin-only**; a workspace admin manages an existing workspace but cannot
mint new ones.

## Credential access

Every signed-in device and allowed app carries an **access**, chosen when it is allowed and
changed later in Settings → Devices & apps (`PUT /api/v2/ingest-tokens/:id/access`,
`PUT /api/v2/connected-apps/:id/access`; session only, effective on the next request). A browser
session has no access limit.

- **All** (the default) reaches everything the person can reach, now and later.
- **Only selected** reaches the chosen workspaces — each **whole**, which includes projects added
  later and work without a project, or limited to **chosen projects**. A project-limited
  workspace reaches no data without a project.

What a credential reaches is the person's own reach under its scopes, **intersected** with its
access; the access never widens anything. In particular:

- A workspace outside the selection answers `404`, like one the person is not a member of, and is
  not listed. Inside a selected workspace the members and the full project list stay visible.
- Work entries and agent sessions outside the selection are neither read nor written: a write
  into an unselected project answers `404`, and lists, summaries, search, and links skip them.
  Other (sessions without a workspace) is reachable only with **All**.
- A report is reached — read, run, previewed, created, sent, discussed, or received — only when
  every workspace and project it covers is in the selection: a whole selected workspace covers a
  report on that workspace, chosen projects cover a report filtered to some of them, and an
  instance-scope report (no workspaces) needs **All**. A delivered copy and its discussion are
  judged by the filters of the version they carry, so narrowing a report later does not open its
  broader earlier versions; a version from before those filters were recorded needs **All**.
- Creating a workspace needs **All**. The instance-admin bypass applies to a token only when it
  carries the `admin` scope; without it, an instance admin's credential reaches only the
  workspaces they are a member of.
- The selection names workspaces and projects, not memberships: losing a membership cuts access
  at once, and the selection is kept (it reaches again if the membership returns). Deleting a
  workspace or project removes it from every selection. A selection that reaches nothing is shown
  as such in Settings.

Allowing or changing one may name only workspaces the person can reach and projects of those
workspaces (`400` otherwise). Allowing an OAuth client again that asks for nothing new is skipped,
so its access stays as chosen.

## Scopes

The short version: work data lives in a workspace, the instance level is administration, and
reports are the deliberate exception — cross-workspace and shareable. See the
[scope hierarchy](./data-model.md#scope-hierarchy) in `data-model.md` for that mental model in
full. Every resource belongs to exactly one scope:

- **Instance** — one per deployment (users, invitations, instance settings, report templates).
- **Workspace** — owned by a workspace (settings, members, projects, unassigned work entries).
- **Project** — owned by a project within a workspace (project-assigned work entries and AI agent
  sessions).
- **User** — owned by a single user, managed self-service (reports, inbox, signed-in devices and
  their tokens, allowed apps, agents and AI provider accounts, bots, AI agent sessions in Other,
  account).
- **Report** — attached to a report's immutable content versions (shares, comments, reactions);
  each resource references the exact version it was created against.

## Principles

1. **Instance admin** can read and write instance-, workspace-, and project-scoped resources and
   settings (the "containers"), **without requiring workspace/project membership** (admin bypass).
   For **user-scoped** resources, instance admin is **read-only** (never write — see self-service
   below), with one bounded exception: **bulk work-entry import** lets an instance admin *set the
   author* of new entries (see the work-entries note). For **report-scoped** resources (shares,
   comments, reactions), instance admin is also
   **read-only** — writing them belongs to the report owner and discussion participants, not admins.
   Secrets are never exposed.
2. **Workspace admin** can read and write workspace resources and settings. For user-scoped
   resources belonging to that workspace's members, workspace admin is **read-only, limited to
   that workspace's data** (`R*`). Secrets are never exposed. (Resources with no workspace
   dimension — e.g. signed-in devices — are out of a workspace admin's reach; see notes on the matrix.)
3. **Template author** can read and write report templates.
4. **A user** can read and write their **own** user-scoped resources. User-scoped resources are
   **self-service**: only the owner may write them (see [Self-service](#self-service)).
5. **A workspace member** can read workspace resources that are **not under a project**
   (workspace settings, member list, project list/metadata, unassigned work entries).
6. **A project member** can read that **project's resources**. A user who is not a member of a
   project cannot read that project's resources.
7. **Secrets** (token values, password) are never readable by anyone — not even the owner,
   except a token's value shown once at issue. The resource that *holds* a secret (e.g. the
   signed-in devices list) is readable as metadata; the secret value itself is never returned.
8. **An archived workspace is read-only.** Every write into it — work entries, projects,
   members, settings, logo, deleting agent sessions — is rejected with `409 conflict`
   until it is unarchived, for every role including admins. Exactly two operations stay allowed:
   unarchiving (`PATCH` with `archived: false`, the only field the route accepts while archived)
   and deleting the workspace. Reads are unaffected. Enforced centrally in
   `requireWorkspaceAccess` (`apps/web/src/server/lib/permissions.ts`). Agent ingest is not
   rejected, so an exporter does not retry: a new session is not placed in an archived workspace
   (it goes to Other), and what arrives for a session already in one is dropped
   (`ingestAgentSessionBatch` in `apps/web/src/db/queries/agent-sessions.ts`). Archiving itself is a workspace-settings write
   (workspace admin), but **deletion is owner-only** (plus instance admins via the bypass).
   A **project** must likewise be archived before it can be deleted (`409 conflict` otherwise),
   though an active project is not read-only the way an archived workspace is.

### Self-service

User-scoped resources are managed by their owner only. Admins get **read** access (per
principles 1–2) but **never write** — there is no admin override for editing a user's reports,
tokens, inbox, or account. This is intentional: data management is self-service.

> Off-boarding (an admin acting on a departed user's data) is a known future need. When it
> arrives it will be a dedicated, audited admin API — out of scope today.

## Access matrix

Legend: `RW` read+write · `R` read · `R*` read limited to the admin's own workspace data ·
`–` no access · `own` own resources only · `(secret hidden)` metadata readable, secret value never returned ·
`with the activity` readable by whoever can read the agent activity it appears on.

Columns: **WS Member** = workspace member who is *not* a project member · **Proj Member** = member
of the project in question (always also a workspace member) · **Self** = the resource's owner.

| Resource (scope) | Instance Admin | Workspace Admin | Template Author | WS Member | Proj Member | Self |
|---|---|---|---|---|---|---|
| Users / Invitations (instance) | RW | – | – | – | – | – |
| Instance settings: email/oauth (instance) | RW | – | – | – | – | – |
| GitHub App config (instance, secrets hidden) | RW | – | – | – | – | – |
| OAuth apps (instance; secret shown once) | RW (session only) | – | – | – | – | – |
| Linked repositories (workspace) | RW | RW | – | R | R | – |
| GitHub identity link (user) | – | – | – | – | – | RW (own, via verified OAuth) |
| Report templates (instance) | RW | R | RW | R | R | R |
| Workspace settings (workspace) | RW | RW | – | R | R | – |
| Members (workspace) | RW | RW | – | R | R | – |
| Projects: list / metadata (workspace) | RW | RW | – | R | R | – |
| Projects: contained resources — work entries and AI agent sessions (project) | R | R* | – | **–** | R | – |
| Work entries — project-assigned (project) | R | R* | – | **–** | R | RW (own) |
| Work entries — unassigned, `projectId = null` (workspace) | R | R | – | R | R | RW (own) |
| AI agent sessions / events (project / workspace) | R | R* | – | per project | per project | R + delete (own); write via ingest token |
| AI agent sessions — in Other (user) | **–** | **–** | – | – | – | R + delete (own) |
| Agents: name and product (user) | with the activity | with the activity | – | with the activity | with the activity | R (own) |
| AI provider account details — provider id, plan (user) | – | – | – | – | – | R (own) |
| Reports (user) | R | R* | – | – | – | RW (own) |
| Inbox / deliveries (user) | R | R* | – | – | – | RW (own) |
| Ingest tokens / signed-in devices (user, secret hidden) | R (metadata) | – | – | – | – | RW (own, secret hidden) |
| Allowed apps (user's OAuth grants) | – | – | – | – | – | R + revoke (own; session only) |
| Account / profile / avatar (user) | R | R | – | R | R | RW (own) |
| Password (secret) | – | – | – | – | – | W (own, value never visible) |
| Report shares (content version) | R | R* | – | – | – | RW (own report) |
| Delivery shares (delivery) | – | – | – | – | – | RW (own received copy) |
| Report discussion: comments / reactions (content version) | R | R* | – | – | – | RW (participants: owner + that version's recipients; comments editable by author only) |

Notes:

- A **project member** can read everything a WS member can, plus the resources of the projects
  they belong to.
- **A project's contained resources are each a user's own.** Admins/project members read them
  (per the row above and the work-entries and sessions rows), but **writes are always author-only** —
  no admin can edit or delete another user's entry, or delete another user's session (the one
  exception is bulk import setting an entry's author on *creation*; see the work-entries note). Only
  the project *container* (name, color, archive) is admin-writable, via the "Projects: list /
  metadata" row.
- **There are no personal API tokens** (#403). Every credential a person uses is received by
  allowing it in the browser — a signed-in device's ingest token and device API token, or an OAuth
  grant (an allowed app) — except an environment token, which its user issues in Settings. A
  credential belongs to its user, not to a workspace — even one limited to selected workspaces
  ([access](#credential-access)) — so workspace admins get no access to them (`–`); only instance
  admins can read signed-in-device metadata (`?ownerUserId`). Secret values are never returned.
  Managing them is interactive (session-only), the one surface deliberately narrower over API/MCP
  than in the UI.
- **Only its user allows and revokes an app, in a browser session.** The
  consent screen grants the scopes the user ticks (`admin` is never ticked by default) and the
  access the user chooses, and neither widens what the user can do. Listing and revoking allowed apps
  (`/api/v2/connected-apps`) is session-only, like the other credentials; an instance admin has no
  view of another user's allowed apps (they hold no secret metadata an admin needs, and a
  disabled user's apps already stop at once).
- **Only an instance admin registers OAuth apps**, in a browser session
  (`/api/v2/oauth-apps`; a token, even with `admin`, is refused): listing them, registering one,
  issuing a server app a new secret, and deleting one. Nobody registers an app for themselves —
  the provider's own client endpoints (`/api/auth/oauth2/create-client` and the rest) are not
  served. A registered app gets nothing by itself: each person allows it, within the scopes the
  admin allowed it (`admin` only if allowed, and never ticked by default), and it then acts as
  that person, never beyond their permissions. Deleting an app revokes every grant and token
  of it at once.
- **A few instance facts are readable without any account.** `GET /instance` is unauthenticated
  because the sign-in page needs it before a session exists: the running version and the
  `emailEnabled`, `authProviders`, `passwordEnabled`, and `selfSignupAvailable` booleans. A signed-in caller also gets
  `githubAppEnabled` and the update check. Only these are exposed — the settings values behind
  them (from-address, OAuth client config) stay instance-admin only, as the matrix says.
- **Nobody may be locked out by the sign-in settings.** An instance admin turns Google, GitHub, and
  password sign-in on and off. Password can go off only while a provider is usable (on, with its
  credentials) and the admin doing it has a usable one linked; while it is off, a provider that is
  the last usable one, or that admin's only usable one, stays on. A user can't unlink their last
  usable method; one whose provider is off doesn't count and can always go. If password is off and no
  provider is usable, password sign-in works anyway, so the instance can be recovered. One function
  decides what is usable (`usableSignIn` in `apps/web/src/core`), for the API and every page.
- **No instance switch gates agent activity.** Ingest — the OTLP endpoint included — needs no
  instance admin to opt in: nothing is captured until a user signs in on a device or issues an
  environment token, so each user opts in for themselves.
- **Avatars are readable by any signed-in user** (`GET /api/v2/users/:userId/avatar`), with no
  shared-workspace check — an image keyed by a user id is not treated as sensitive. The rest of the
  profile row follows the matrix.
- **Work entries are hybrid-scoped.** Writes are always author-only (self-service). Reads depend
  on `projectId`: assigned entries are project-scoped (project members + admins); unassigned
  entries (`projectId = null`, the state left when a project is deleted) are workspace-scoped.
- **Bulk import may attribute entries to other users — instance admin only.** The batch import
  endpoint (`POST /api/v2/work-entries/batch`, behind `spantail entries import`) lets a line name
  its author by email (the `user` field). This is the one write path where an admin sets another
  user's authorship, and it is bounded: only an instance admin may name an author other than
  themselves, the email must resolve to an existing **member of the target workspace**, and the
  result stays idempotent by `externalId` (a re-import updates the same author's entries, never
  re-owns them). Non-admins may only author as themselves — like the `filters.userIds` report
  path, this is an API-level admin capability, not a relaxation of author-only editing.
- **A report's content is owner-scoped by default.** Rendering restricts entries to the owner's
  own work unless `filters.userIds` lists other authors. The web app never sets `userIds`, so a
  web-created report always covers only the owner's entries — even an instance-scope report
  spanning every workspace, and even for an instance admin. Including other authors is an API-only
  path and is still bounded by the owner's entry-read access (the rows above).
- **`R*` for workspace admins** (reading a member's user-scoped resources limited to that
  workspace's data) is realized through **single-workspace reports**: a workspace admin reads a
  report — and, by extension, its inbox deliveries, shares, and discussion — only when the report
  is scoped to exactly that one workspace (`filters.workspaceIds === [thatWorkspace]`). A
  multi-workspace report is not a per-workspace partial view, so it stays instance-admin-only
  (`R`). The admin read is addressed by query param: `?ownerUserId` (instance admin, `R`) or
  `?workspaceId` (workspace admin, `R*`) on the collection endpoints; both run through the
  scope-based guards, so they are reachable over OAuth/MCP.
- **AI agent sessions** carry a denormalized `workspaceId`, so an admin read is scoped directly by it:
  a workspace/instance admin reads all agent activity in the workspace (`R`/`R*`), a member reads
  only their projects' activity plus their own; a session without a project is visible to its
  user and the workspace's admins. A session the caller cannot read answers 404, as if it did not
  exist. Raw agent **events** (per-model-call telemetry)
  have **no read route** for any role — only aggregated AI agent sessions are readable.
- **Every session has a user.** Activity not tied to a user is not captured, so there is no
  session without a user to grant anyone access to. An environment where nobody can sign in is
  captured with an environment token the user issues and places in that environment. Whether the
  GitHub App picks up the results of environments that cannot hold a token is decided in #320.
- **A bot is its user's**, known by the name it claims, and belongs to no workspace. **Everyone
  who can see a session sees its bot name**, as with its agent. Nobody renames a bot; its user
  stops it by revoking the ingest token it sends with.
- **An agent's name and product are visible to everyone who can see its activity**; the details
  of its AI provider account (account id, plan, organization) are visible only to its user
  (`GET /api/v2/agents`). Only its user renames an agent (`PATCH /api/v2/agents/:id`; another
  user's agent answers 404, admins included); its color is derived from its id, so nobody sets
  it.
- **Activity in Other is visible only to its user** — not to workspace admins or instance
  admins, and it counts in no workspace's aggregates or reports. Its title is visible only to the
  user too. Only its user moves it out of Other: by a link file, by assigning only that session
  to a workspace they are a live member of (`POST /api/v2/agent-sessions/:id/assign`), or by
  linking its repository to a project (`POST /api/v2/agent-sessions/:id/link-repository`), which
  needs the same permission as linking one in Settings — instance admin or an admin of the target
  workspace — and works only for a repository linked to no project yet. Linking moves only
  the caller's own past sessions of that repository in Other (none with an explicit destination,
  each only into a workspace they are a member of); other users' past sessions in Other stay.
- **A project's issues and pull requests count only what the viewer may read**
  (`GET /api/v2/projects/:id/github-items` and `…/github-items/:owner/:name/:number`, and a
  workspace's, `GET /api/v2/workspaces/:id/github-items` and `…/github-items/:owner/:name/:number`).
  Any member of the project's workspace may
  ask; each issue's or pull request's work time and tokens add up only the work entries and
  sessions the caller can read under the rules above, so a total never reveals hidden activity,
  and one the caller can read nothing behind is not listed. GitHub's facts about it (title,
  state) are shown only for a repository linked to a project of the same workspace — here, and in a
  work entry's (`/work-entries/:id/github-items`) and a session's
  (`/agent-sessions/:id/github-items`) GitHub section, for the entry's or session's workspace:
  anyone may put any reference on their own work entry, so a reference grants nothing, and another
  workspace's repository stays named by its number.
- **The Agent activity page reads only the caller's own sessions** (`GET
  /api/v2/agent-sessions/summary?scope=mine`, and its session lists narrowed to the caller) — in
  Other and in the workspaces they are a member of — never another user's, admins included.
- **A session is never placed in a workspace its user is not a member of**, whatever the
  linked repository or an explicit destination says, nor in an archived workspace; it goes to
  Other instead (see [`data-model.md`](./data-model.md#destination-workspace-and-project)).
  The check is workspace membership only: a session may land in a project its user is not a
  member of, where it follows that project's permissions — its user still reads it as their own.
  Linking a repository never moves another user's activity out of Other into a workspace.
- **Linked repositories are admin-managed** although they also place AI agent sessions
  (#315): instance admins and workspace admins edit them and members read them (the matrix above).
  Membership bounds their reach — they place only the activity of the workspace's members — so they
  need no per-user consent; the
  [admin guide](https://docs.spantail.com/admin/github-repositories/) says so.
  Activity that arrives for a session already in a workspace that has since been archived is
  dropped, not stored: the session stays as it was.
- **Share links are creator-owned.** A share references an immutable content version and is
  managed (listed, revoked) only by whoever minted it — the report owner from the report screen,
  or a delivery recipient from a received message. The two mint paths never see each other's
  links. **Delivery shares follow the email model**: the received copy is the recipient's (they
  can already download it), so minting re-checks no workspace membership — the sender's
  recipient validation at send time is the dissemination gate. Admin visibility of delivery
  shares is deliberately not provided; admins can read the delivery body itself via the
  inbox rows above.
- **AI agent sessions/events are written only through an ingest token** — not by a user's normal
  session or any other token. Ingest tokens are **write-only**: a leaked one cannot read anything. The
  human-role write is the user's own: **deleting** their own sessions.
- **An ingest token is created only by its user in a browser session**: by allowing a sign-in
  request, or by issuing an environment token in Settings (`POST /api/v2/ingest-tokens`, whose
  plaintext is returned once). The client signing in holds no credential; the user allows its
  request at `/connect` while signed in, ticking its scopes (`admin` is never ticked by default) and
  choosing its access, and the token goes to the user who allowed it. Allowing,
  denying, issuing, listing, and revoking signed-in devices are session-only — an OAuth access token, a
  device API token, or an ingest token cannot do them — with one exception: signing out,
  an ingest token revokes its own device, both tokens (`DELETE /api/v2/connection`), and no other
  device. A signed-in device's device API token is created together with its ingest
  token and stops with it, as does every credential of a disabled user. An expired environment token
  is rejected like a revoked one. An instance admin may read another user's signed-in-device metadata
  (`?ownerUserId`); nobody else can see or revoke them. A client signing in again can only
  replace a token of the user who allows the new one.
- **GitHub-originated writes act as the linked user, never as the App.** A `@spantail`
  comment creates a work entry only when the commenter's GitHub account (matched by
  immutable numeric user id) is linked to a Spantail user who is a member of the
  workspace the repository is linked to — the normal author-only write, just triggered from GitHub.
  GitHub org membership or repo `author_association` grants nothing by itself; it only gates whether
  the bot replies at all (insiders get onboarding/error replies, outsiders get silence). The `#N`
  log-work API path runs under the caller's own token or session with the same workspace/project
  checks as a direct work-entry create. Whether an App is configured (`githubAppEnabled` in `GET
  /instance`) is readable by any signed-in user to gate the Connect card.

## UI vs API/MCP

- The Web SPA hides actions for usability (e.g. it never shows an edit/delete control on another
  user's work entry). This is convenience, not the security boundary.
- The REST API and MCP enforce this spec directly. **MCP** (the remote `/mcp` endpoint and the CLI
  stdio server) issues loopback REST calls carrying the caller's token, so every MCP tool inherits
  the exact same authorization as the REST API.
- Therefore the API/MCP surface is *broader* than the UI by design. It is never *intentionally*
  broader than this spec — the API never loosens a rule merely because the UI hides it. The lone
  exception runs the other way: listing your own signed-in devices and allowed apps is
  session-only.

## Intentional deviations

The implementation matches this spec. The behaviors below are deliberate refinements, called out
here so they are not mistaken for divergence:

- **Workspace-admin `R*` is single-workspace-only.** A multi-workspace report is not a
  per-workspace partial view, so it stays instance-admin-only (`R`). See the `R*` note under the
  [Access matrix](#access-matrix).
- **Frozen snapshots are point-in-time.** The project ACL is enforced at live render/read time, so
  a snapshot captures exactly what its author could see when it was generated. Persisted report
  content (`GET /api/v2/reports/:id`, `GET /api/v2/messages/:id`, public `/share/:token`) is not
  re-filtered on later reads.
- **A session's model calls are read with the session.** `GET /api/v2/agent-sessions/:id/calls`
  returns them to whoever can read the session, and 404 to anyone else; there is no other way to
  read them, and no way to change them but ingest.
- **Activity in Other is hidden from admins.** Principle 1 gives instance admins read access
  to user-scoped resources, but activity in Other is visible only to its user: it belongs to
  no workspace and may come from a private or another organization's repository.
- **Deleting AI agent sessions is owner-only.** No admin override: a session is its user's own
  telemetry, and admins never write user data (see [Self-service](#self-service)). The bulk route
  (`POST /api/v2/agent-sessions/delete`) is all-or-nothing and answers 404 (not 403) for any id that
  is missing or foreign, so it cannot be used to probe other users' session ids. A user can also
  delete, in one request, every session that began on one of their signed-in devices — revoked or
  not, in any workspace or in Other — and list them first (`?ingestTokenId=`), to clean up after a
  lost or stolen device. Both reach workspaces the user has left, whose sessions they otherwise no
  longer read. Another user's ingest token is not found, admins included.
- **A Codex subagent follows its top-level session.** Its row is not readable, movable, or deletable
  on its own — its id answers 404 — and its tokens and model calls are visible to whoever can read
  that session.
  Ingest attaches a subagent only to a session of the ingest token's own user and the same product,
  whatever id the client sends (see [`data-model.md`](./data-model.md#codex-subagents)).
- **A deleted session can come back.** If its user continues it, it is recorded again: first its new
  model calls, and its earlier ones too once the hooks send the whole local record again (when the
  session ends or is resumed). Nothing prevents this.
- **Links from work entries to AI agent sessions assert provenance, not visibility.** When a work
  entry is created or edited with linked AI agent sessions (`agentSessionIds` on `POST` or `PATCH
  /api/v2/work-entries`), every linked session must be the caller's **own**, in the entry's
  workspace — being able to *read* a colleague's session (admin or project member) is not enough,
  since a link claims "my work came with this session". Only the entry's author changes its links
  (and its GitHub issues and pull requests), like any other field. The read side is the reverse and
  does not widen visibility: `GET /api/v2/work-entries/:id/agent-sessions` requires read access to
  the work entry, then filters the linked sessions by the **same** private-by-default session access
  as `GET /api/v2/agent-sessions`, so a viewer sees only the subset of linked sessions they could
  already read directly (a non-owner may get an empty list). The other direction is symmetric: `GET
  /api/v2/agent-sessions/:id/work-entries` requires read access to the session, then returns only
  the linked work entries the viewer could read (an Other session, readable only by its owner, lists
  only the owner's entries). The per-issue totals of `GET /api/v2/work-entries/:id/github-items`
  likewise count only entries the viewer could read.
- **Removing a link to an issue or pull request is owner-only.** `POST
  /api/v2/workspaces/:id/github-items/:owner/:name/:number/unlink` takes it off the caller's own
  work entries (`work_entry_github_links`) and agent sessions (`refs`, their bots' included) in
  the workspace, within their credential's selection — never anyone else's, admins included. The
  cached facts (`github_items`) and an entry's GitHub provenance (`work_entry_github_refs`) stay.
- **Off-boarding is future work.** Admins never *write* user-scoped resources (see
  [Self-service](#self-service)); acting on a departed user's data will be a dedicated, audited
  admin API when the need arrives.
