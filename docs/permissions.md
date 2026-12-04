# Permissions & resource visibility

This is the canonical reference for **who can read and write each resource** in
Spantail. It defines the model the implementation follows. A few deliberate
refinements are called out under [Intentional deviations](#intentional-deviations) so
they are not mistaken for divergence.

For the entities this model governs — what they are and how they relate — see
[`data-model.md`](./data-model.md).

> **On the `v2` branch**, the rules for agent activity — ingest tokens, bots, AI provider
> accounts, unclassified sessions, and sessions without a user — describe the V2 design
> ([`data-model.md`](./data-model.md#domain-agent-activity)), which the V2 features implement one
> by one. V2 keeps the V1 access model for agent activity: a session follows its project and
> workspace permissions, and an unclassified session is visible only to its user. Open points
> are listed under [Open points (V2)](#open-points-v2). Items marked *derived*
> follow from agreed rules but are not yet confirmed on their own.

Business logic lives in `packages/core`/`packages/db`; the REST API (`/api/v1`, and
`/api/v2` alongside it in V2) is the only enforcement point. The Web SPA, CLI, and MCP are all clients of that API. The Web UI
intentionally exposes only a usability-driven subset of what the API allows — **the API and
MCP are not constrained by the UI and follow this spec directly.**

## Roles

| Role | Where it lives | Meaning |
|---|---|---|
| Instance admin | `user.isAdmin` (`packages/db/src/schema/auth.ts`) | System-wide super admin. |
| Template author | `user.canManageTemplates` | May author instance-wide report templates without being an instance admin. |
| Workspace owner | `workspace_members.role = "owner"` | Workspace creator. Same powers as workspace admin, but cannot be removed. The only workspace role that can **delete** the workspace. |
| Workspace admin | `workspace_members.role = "admin"` | Manages a workspace and its resources/settings. |
| Workspace member | `workspace_members.role = "member"` | Belongs to a workspace. |
| Project member | `project_members` (`packages/db/src/schema/domain.ts`) | Belongs to a specific project. Binary membership (no per-project role), managed by workspace admins. |
| Self | the resource's owner (`userId` / `ownerUserId`) | The user who owns a user-scoped resource. |
| User ingest token | a user's ingest token, created when they connect a machine | Write-only **ingest** of agent activity as that user: every session it carries has that user, and no claimed value can remove it. The server resolves each session's destination and places it only in a workspace the user is a live member of; otherwise the session is unclassified. It reads nothing. |
| Workspace ingest token | a token issued by a workspace admin | Write-only **ingest** of agent activity for bots, belonging to no person: every session it carries has no user and belongs to the token's workspace. It reads nothing, and it is not used for sessions a person starts (*derived*). |

Workspace roles are ranked `member < admin < owner` (`apps/web/src/server/lib/permissions.ts`).
"Workspace admin" in this document means **owner or admin** unless stated otherwise.
An **instance admin satisfies any workspace-role requirement** regardless of whether (or with
what role) they happen to be a member — the admin bypass (Principle 1) is not demoted by an
incidental `member` row.

A member's role is fixed when they are added (`POST /api/v1/workspaces/:id/members`): there is no
role-change route, so a member can only be removed and re-added at another role. **Creating a
workspace is instance-admin-only**; a workspace admin manages an existing workspace but cannot
mint new ones.

## Scopes

The short version: work data lives in a workspace, the instance level is administration, and
reports are the deliberate exception — cross-workspace and shareable. See the
[scope hierarchy](./data-model.md#scope-hierarchy) in `data-model.md` for that mental model in
full. Every resource belongs to exactly one scope:

- **Instance** — one per deployment (users, invitations, instance settings, report templates).
- **Workspace** — owned by a workspace (settings, members, projects, unassigned work entries).
- **Project** — owned by a project within a workspace (project-assigned work/agent entries).
- **User** — owned by a single user, managed self-service (reports, inbox, API tokens, user
  ingest tokens, AI provider accounts, unclassified agent sessions, account).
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
   dimension — e.g. API tokens — are out of a workspace admin's reach; see notes on the matrix.)
3. **Template author** can read and write report templates.
4. **A user** can read and write their **own** user-scoped resources. User-scoped resources are
   **self-service**: only the owner may write them (see [Self-service](#self-service)).
5. **A workspace member** can read workspace resources that are **not under a project**
   (workspace settings, member list, project list/metadata, unassigned work entries).
6. **A project member** can read that **project's resources**. A user who is not a member of a
   project cannot read that project's resources.
7. **Secrets** (API token values, password) are never readable by anyone — not even the owner,
   except a token's value shown once at creation. The resource that *holds* a secret (e.g. the
   token list) is readable as metadata; the secret value itself is never returned.
8. **An archived workspace is read-only.** Every write into it — work entries, agent ingest,
   projects, members, settings, logo — is rejected with `409 conflict`
   until it is unarchived, for every role including admins. Exactly two operations stay allowed:
   unarchiving (`PATCH` with `archived: false`, the only field the route accepts while archived)
   and deleting the workspace. Reads are unaffected. Enforced centrally in
   `requireWorkspaceAccess` / `requireAgentIngestWorkspace`
   (`apps/web/src/server/lib/permissions.ts`). Archiving itself is a workspace-settings write
   (workspace admin), but **deletion is owner-only** (plus instance admins via the bypass).
   A **project** must likewise be archived before it can be deleted (`409 conflict` otherwise),
   though an active project is not read-only the way an archived workspace is.

### Self-service

User-scoped resources are managed by their owner only. Admins get **read** access (per
principles 1–2) but **never write** — there is no admin override for editing a user's reports,
tokens, agents, inbox, or account. This is intentional: data management is self-service.

> Off-boarding (an admin acting on a departed user's data) is a known future need. When it
> arrives it will be a dedicated, audited admin API — out of scope today.

## Access matrix

Legend: `RW` read+write · `R` read · `R*` read limited to the admin's own workspace data ·
`–` no access · `own` own resources only · `(secret hidden)` metadata readable, secret value never returned.

Columns: **WS Member** = workspace member who is *not* a project member · **Proj Member** = member
of the project in question (always also a workspace member) · **Self** = the resource's owner.

| Resource (scope) | Instance Admin | Workspace Admin | Template Author | WS Member | Proj Member | Self |
|---|---|---|---|---|---|---|
| Users / Invitations (instance) | RW | – | – | – | – | – |
| Instance settings: email/oauth/agents (instance) | RW | – | – | – | – | – |
| GitHub App config (instance, secrets hidden) | RW | – | – | – | – | – |
| GitHub repo mappings (workspace) | RW | RW | – | R | R | – |
| GitHub identity link (user) | – | – | – | – | – | RW (own, via verified OAuth) |
| Report templates (instance) | RW | R | RW | R | R | R |
| Workspace settings (workspace) | RW | RW | – | R | R | – |
| Members (workspace) | RW | RW | – | R | R | – |
| Projects: list / metadata (workspace) | RW | RW | – | R | R | – |
| Projects: contained resources — work/agent entries (project) | R | R* | – | **–** | R | – |
| Work entries — project-assigned (project) | R | R* | – | **–** | R | RW (own) |
| Work entries — unassigned, `projectId = null` (workspace) | R | R | – | R | R | RW (own) |
| Agent sessions / events — with a user (project / workspace) | R | R* | – | per project | per project | R + delete (own); write via user ingest token |
| Agent sessions — without a user (project / workspace) | R | R | – | per project; without a project: open | per project; without a project: open | – (no user); write via workspace ingest token or the GitHub App webhook |
| Agent sessions — unclassified (user) | **–** | **–** | – | – | – | RW (own: read, assign a workspace and project) |
| Bots (workspace) | open | open | – | open | open | – |
| AI provider accounts (user) | open | open | – | open | open | RW (own: display name) |
| Workspace ingest tokens (workspace, secret hidden) | RW | RW (issue / revoke) | – | – | – | – |
| Reports (user) | R | R* | – | – | – | RW (own) |
| Inbox / deliveries (user) | R | R* | – | – | – | RW (own) |
| API tokens (user, secret hidden) | R (metadata) | – | – | – | – | RW (own, secret hidden) |
| User ingest tokens (user, secret hidden) | R (metadata) | – | – | – | – | RW (own, secret hidden) |
| Account / profile / avatar (user) | R | R | – | R | R | RW (own) |
| Password (secret) | – | – | – | – | – | W (own, value never visible) |
| Report shares (content version) | R | R* | – | – | – | RW (own report) |
| Delivery shares (delivery) | – | – | – | – | – | RW (own received copy) |
| Report discussion: comments / reactions (content version) | R | R* | – | – | – | RW (participants: owner + that version's recipients; comments editable by author only) |

Notes:

- A **project member** can read everything a WS member can, plus the resources of the projects
  they belong to.
- **A project's contained resources are user-authored entries.** Admins/project members read them
  (per the row above and the work-entries rows), but **writes are always author-only** — no admin
  can edit or delete another user's entry (the one exception is bulk import setting an entry's
  author on *creation*; see the work-entries note). Only the project *container* (name, color,
  archive) is admin-writable, via the "Projects: list / metadata" row.
- **API tokens have no workspace dimension** — a token grants access across all of the owner's
  workspaces. There is no workspace-scoped view of a token, so workspace admins get no token
  access (`–`); only instance admins can read token metadata (`?ownerUserId`). Secret values are
  never returned. Listing your *own* tokens requires a **session**, not a PAT: token management is
  interactive, so this is the one route deliberately narrower over API/MCP than in the UI.
- **A few instance booleans are readable without any account.** `email-enabled`, `agents-enabled`,
  `realtime-enabled`, and `auth-providers` are unauthenticated because the login screen needs them
  before a session exists; `github/enabled` needs a signed-in user. Only these on/off booleans are
  exposed — the settings values behind them (from-address, OAuth client config) stay instance-admin
  only, as the matrix says.
- **No instance switch gates V2 agent activity.** The `agents` instance setting gates only the V1
  agent features (registered agents, agent tokens, V1 ingest) and is removed with them in
  `v2.0.0`. V2 ingest — the OTLP endpoint included — needs no instance admin to opt in: nothing is
  captured until a user connects a machine, so each user opts in for themselves.
- **Avatars are readable by any signed-in user** (`GET /api/v1/avatars/:userId`), with no
  shared-workspace check — an image keyed by a user id is not treated as sensitive. The rest of the
  profile row follows the matrix.
- **Work entries are hybrid-scoped.** Writes are always author-only (self-service). Reads depend
  on `projectId`: assigned entries are project-scoped (project members + admins); unassigned
  entries (`projectId = null`, the state left when a project is deleted) are workspace-scoped.
- **Bulk import may attribute entries to other users — instance admin only.** The batch import
  endpoint (`POST /api/v1/work-entries/batch`, behind `spantail entries import`) lets a line name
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
  scope-based guards, so they are reachable over PAT/MCP.
- **Agent sessions** carry a denormalized `workspaceId`, so an admin read is scoped directly by it:
  a workspace/instance admin reads all agent activity in the workspace (`R`/`R*`), a member reads
  only their projects' activity plus their own; a session without a project is visible to its
  user and the workspace's admins. This is the V1 model, kept for V2 sessions
  (`/api/v2/agent-sessions`). A session the caller cannot read answers 404, as if it did not
  exist. Raw agent **events** (per-model-call telemetry)
  have **no read route** for any role — only aggregated agent sessions are readable.
- **Sessions without a user** (a team bot's, from a workspace ingest token or the GitHub App
  webhook) are never unclassified; they follow the workspace and project permissions like any
  other session in the workspace (*derived*). Since they belong to no user, there is no owner
  read or delete.
- **Unclassified sessions are visible only to their user** — not to workspace admins or instance
  admins, and they count in no workspace's aggregates or reports. Only the user assigns one to a
  workspace (and optionally a project), only to a workspace they are a member of, and only with a
  project of that workspace; from then on it follows that workspace's permissions. Its title is
  visible only to the user too.
- **A session is never placed in a workspace its user is not a member of**, whatever the
  repository mapping or an explicit destination says, nor in an archived workspace; it arrives
  unclassified instead (see [`data-model.md`](./data-model.md#destination-workspace-and-project)).
  The check is workspace membership only: a session may land in a project its user is not a
  member of, where it follows that project's permissions — its user still reads it as their own.
  A mapping change never moves another user's unclassified sessions into a workspace.
  Activity that arrives for a session already in a workspace that has since been archived is
  dropped, not stored: the session stays as it was.
- **Share links are creator-owned.** A share references an immutable content version and is
  managed (listed, revoked) only by whoever minted it — the report owner from the report screen,
  or a delivery recipient from a received message. The two mint paths never see each other's
  links. **Delivery shares follow the email model**: the received copy is the recipient's (they
  can already download it), so minting re-checks no workspace membership — the sender's
  recipient validation at send time is the dissemination gate. Admin visibility of delivery
  shares is deliberately not provided (v1); admins can read the delivery body itself via the
  inbox rows above.
- **Agent sessions/events are written only through the ingest paths** — a user ingest token, a
  workspace ingest token, or the GitHub App webhook (signature-verified) — not by a user's normal
  session or PAT. Ingest tokens are **write-only**: a leaked one cannot read anything. A
  **workspace ingest token is issued and revoked by that workspace's admins** (and instance admins
  through the admin bypass). The human-role writes are the user's own: **deleting** their own
  sessions and **assigning** their own unclassified sessions.
- **A user ingest token is created only by approving a connect request in a browser session.**
  The connecting client holds no credential; the user approves its code at `/connect` while
  signed in, and the token goes to the approving user. Approving, denying, listing, and revoking
  connected machines are session-only — a PAT or an ingest token cannot do them — as for API
  tokens. An instance admin may read another user's connected-machine metadata
  (`?ownerUserId`); nobody else can see or revoke them. A reconnecting client can only replace a
  token of the user who approves the new one.
- **GitHub-originated writes act as the linked user, never as the App.** A `@spantail`
  comment creates a work entry only when the commenter's GitHub account (matched by
  immutable numeric user id) is linked to a Spantail user who is a member of the mapped
  workspace — the normal author-only write, just triggered from GitHub. GitHub org
  membership or repo `author_association` grants nothing by itself; it only gates whether
  the bot replies at all (insiders get onboarding/error replies, outsiders get silence).
  The `#N` log-work API path runs under the caller's own PAT/session with the same
  workspace/project checks as a direct work-entry create. Whether an App is configured
  (`GET /instance/github/enabled`, a boolean) is readable by any signed-in user to gate
  the Connect card.

## UI vs API/MCP

- The Web SPA hides actions for usability (e.g. it never shows an edit/delete control on another
  user's work entry). This is convenience, not the security boundary.
- The REST API and MCP enforce this spec directly. **MCP** (the remote `/mcp` endpoint and the CLI
  stdio server) issues loopback REST calls carrying the caller's token, so every MCP tool inherits
  the exact same authorization as the REST API.
- Therefore the API/MCP surface is *broader* than the UI by design. It is never *intentionally*
  broader than this spec — the API never loosens a rule merely because the UI hides it. The lone
  exception runs the other way: listing your own API tokens and connected machines is
  session-only.

## Open points (V2)

Settled by the feature that implements each; a draft is a starting point, not a decision.

- **Who may see AI provider accounts.** Draft: only their user.
- **Who may see, rename, and stop bots.** No draft yet.
- **Who may edit the repository mapping** now that it also resolves agent sessions. Today
  instance admins and workspace admins edit it and members read it (the matrix above).
- **Who may read a session without a user and without a project** (for example, a team bot
  running outside a repository). Under the V1 model only admins would see it, since it has no
  project and no user. No draft yet.
- **Who may delete a session without a user.** No draft yet.

## Intentional deviations

The implementation matches this spec. The behaviors below are deliberate refinements, called out
here so they are not mistaken for divergence:

- **Workspace-admin `R*` is single-workspace-only.** A multi-workspace report is not a
  per-workspace partial view, so it stays instance-admin-only (`R`). See the `R*` note under the
  [Access matrix](#access-matrix).
- **Frozen snapshots are point-in-time.** The project ACL is enforced at live render/read time, so
  a snapshot captures exactly what its author could see when it was generated. Persisted report
  content (`GET /api/v1/reports/:id`, `GET /api/v1/inbox/:id`, public `/share/:token`) is not
  re-filtered on later reads.
- **Raw agent events have no read route.** Only aggregated agent entries are readable; per-turn
  event telemetry is write-only (ingest), for every role.
- **Unclassified sessions are hidden from admins.** Principle 1 gives instance admins read access
  to user-scoped resources, but an unclassified session is visible only to its user: it belongs to
  no workspace yet and may come from a private or another organization's repository.
- **Agent-entry deletion is owner-only.** No admin override: agent entries are the owner's own
  telemetry, and admins never write user data (see [Self-service](#self-service)). The bulk route
  is all-or-nothing and answers 404 (not 403) for any id that is missing or foreign, so it cannot
  be used to probe other users' session ids. V2 agent sessions follow the same rule
  (`POST /api/v2/agent-sessions/delete`), and their user can also delete, in one request, every
  session one of their connected machines sent — revoked or not, in any workspace or
  unclassified — and list them first (`?ingestTokenId=`), to clean up after a lost or stolen
  machine. Another user's ingest token is not found, admins included.
- **Work-entry → agent-entry links assert provenance, not visibility.** When a work entry is
  created from agent sessions (`agentEntryIds` on `POST /api/v1/work-entries`), every linked entry
  must be the caller's **own** — being able to *read* a colleague's session (admin or project
  member) is not enough, since a link claims "my work came from this session". The read side is
  the reverse and does not widen visibility: `GET /api/v1/work-entries/:id/agent-entries` (the
  entry dialog's session summary) requires read access to the work entry, then filters the linked
  sessions by the **same** private-by-default agent-entry ACL as `GET /api/v1/agent-entries`, so a
  viewer sees only the subset of linked sessions they could already read directly (a non-owner may
  get an empty list).
- **Off-boarding is future work.** Admins never *write* user-scoped resources (see
  [Self-service](#self-service)); acting on a departed user's data will be a dedicated, audited
  admin API when the need arrives.
