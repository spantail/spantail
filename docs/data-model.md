# Data model & resources

This page maps **what entities Spantail stores and how they relate** — the structural
companion to [`permissions.md`](./permissions.md), which covers **who may read and write each
resource**. Read this first to learn the shape of the data; read permissions for the access rules
layered on top.

It is a **map, not a field reference**. The single source of truth for exact columns, types, and
validation stays in code:

- **Database tables** — Drizzle schema in `apps/web/src/db/schema` (one file per domain).
- **Domain types & request/response shapes** — Zod schemas in `apps/web/src/core`.

Where this page names a table in prose or catalogs it uses the SQL name (`work_entries`), and
where it names a column it uses that column's Zod field name (`entryDate`) — noting the SQL name
too where the two differ. Enum values and identifiers borrowed from other systems (OTel, Claude
Code transcripts) keep their original spelling. The high-level diagrams group resources
informally. Where this page names a scope or role it matches the vocabulary in
[`permissions.md`](./permissions.md). All timestamps are UTC; see
[Conventions](#conventions) for the date/duration rules.

## Scope hierarchy

The short version: **work data lives in a workspace** — entries, agent activity, and projects all
belong to the workspace where the work happened. The instance level above is administration: user
accounts, invitations, instance settings, and report templates. Alongside, each user owns their
account and credentials. **Reports are the deliberate exception** — the one work-data surface that
can cut across a user's workspaces (their own data, by default) and the unit of sharing.

The precise form of that rule is the five-scope model below, the same one
[`permissions.md`](./permissions.md#scopes) gates access by. Every resource belongs to exactly one
**scope**. Scopes nest: an instance contains workspaces, a workspace contains projects. Users are
instance-wide principals that own their personal resources; a report's immutable content versions
carry its shares and discussion. Each user account, with its sessions and OAuth links, is also a
single user's own resource.

```mermaid
flowchart TB
    subgraph INSTANCE["Instance — one per deployment"]
        instNote["user accounts · instance settings<br/>invitations · report templates"]
        subgraph WORKSPACE["Workspace — org unit: department / team / client"]
            wsNote["settings · members · projects<br/>unassigned work entries · agent activity"]
            subgraph PROJECT["Project"]
                projNote["project members<br/>project-assigned work entries & AI agent sessions"]
            end
        end
    end

    subgraph USER["User — instance-wide, self-service"]
        userNote["account · sign-in sessions<br/>signed-in devices · allowed apps · agents · AI provider accounts · bots<br/>agent activity in Other · reports · inbox"]
    end

    subgraph REPORT["Report"]
        repNote["shares · comments · reactions"]
    end

    USER -. "owns" .-> REPORT
```

| Scope | Resources that live here |
|---|---|
| **Instance** | `user`, `verification`, `instance_settings`, `user_invitations`, `report_templates`, `github_app_config`, `github_installations`, `github_items`, OAuth clients and resources |
| **Workspace** | `workspaces`, `workspace_members`, `projects`, unassigned `work_entries`, workspace-level AI agent sessions / events, `github_repo_mappings`, `work_entry_agent_entries` / `work_entry_github_refs` / `work_entry_github_links` (all follow their parents) |
| **Project** | `project_members`, project-assigned `work_entries` / AI agent sessions |
| **User** | `session`, `account`, ingest tokens (signed-in devices), allowed apps (`oauth_consent` and its tokens), agents, AI provider accounts, bots, AI agent sessions in Other and their events, `github_identities`, `reports`, `report_content`, inbox (`report_deliveries`, `delivery_flags`), profile |
| **Report** | `report_shares`, `report_comments`, `report_reactions` |

> Two resources are **hybrid-scoped** by a nullable `projectId`: a work entry or AI agent session is
> **project-scoped** when assigned to a project and **workspace-scoped** when not (the state left
> after a project is deleted). An AI agent session has a third state: in **Other** it has no
> workspace and belongs to its user alone. A Codex subagent's row has none of these of its own: its
> top-level session's apply. See [`permissions.md`](./permissions.md) for what that means for reads.

## Entity map

The spine of the model: a `user` joins `workspaces`, which contain `projects`; humans log
`work_entries` and agents — run directly by a user or by a bot — produce AI agent sessions onto the
same timeline; `reports` filter over that
data and fan out to shares, deliveries, and discussion.

```mermaid
flowchart LR
    user["user"]
    ws["workspaces"]
    proj["projects"]
    we["work_entries"]
    bot["bots"]
    ae["AI agent sessions"]
    report["reports"]
    tpl["report_templates"]
    dist["shares · deliveries · discussion"]

    user -->|"member of"| ws
    ws -->|"contains"| proj
    user -->|"logs"| we
    we -. "optionally assigned to" .-> proj
    user -->|"runs agents (on a signed-in device)"| ae
    user -->|"owns"| bot
    bot -->|"runs agents"| ae
    ae -. "scoped to (unless in Other)" .-> ws
    we -. "created from (m:n)" .-> ae
    we -->|"scoped to"| ws
    user -->|"owns"| report
    report -. "picks (no FK)" .-> tpl
    report -. "filters over" .-> ws
    report -->|"fans out to"| dist
```

The five domains below give the precise relationships within each area.

## Domain: Identity & access

Accounts, authentication substrate, OAuth clients and grants, and instance configuration. There are
no personal API tokens (#403): every credential a person uses is received by allowing it in the
browser — a signed-in device ([Agent activity](#domain-agent-activity)) or an OAuth grant — except an
environment token, which its user issues in Settings.

Schema: [`apps/web/src/db/schema/auth.ts`](../apps/web/src/db/schema/auth.ts), [`oauth.ts`](../apps/web/src/db/schema/oauth.ts), [`credential-access.ts`](../apps/web/src/db/schema/credential-access.ts) (`oauth_consent_access`), [`instance.ts`](../apps/web/src/db/schema/instance.ts) ·
Core types: [`apps/web/src/core/user.ts`](../apps/web/src/core/user.ts), [`instance.ts`](../apps/web/src/core/instance.ts), [`invitation.ts`](../apps/web/src/core/invitation.ts)

```mermaid
erDiagram
    user ||--o{ session : "authenticates"
    user ||--o{ account : "OAuth / password link"
    user ||--o{ user_invitations : "invitedBy"
    user ||--o{ oauth_consent : "allows"
    oauth_consent ||--o{ oauth_consent_access : "selects"
    oauth_client ||--o{ oauth_consent : "allowed by"
    oauth_client ||--o{ oauth_access_token : "issued"
    oauth_client ||--o{ oauth_refresh_token : "issued"
    oauth_refresh_token ||--o{ oauth_access_token : "refreshes"
    oauth_client ||--o{ oauth_client_resource : "may request"
    oauth_resource ||--o{ oauth_client_resource : "requested by"
    oauth_client ||--o{ device_code : "asks to allow"
    user ||--o{ device_code : "allows"
```

| Entity | Scope | Purpose | Key relationships |
|---|---|---|---|
| `user` | Instance | A person's account. Instance flags: `isAdmin`, `canManageTemplates`, `disabled`. Optional `timezone` (IANA, null → UTC) — the per-user lens for local dates and clock display. `recordAgentSessionTitles` (default on) — whether ingest records the user's AI agent session titles. | Root of most ownership edges |
| `session` | User | Better Auth sign-in session. | belongs to `user` (cascade) |
| `account` | User | OAuth provider link (google, github) or password credential. A user added while password sign-in is off has none until their first Google or GitHub sign-in. | belongs to `user` (cascade) |
| `verification` | Instance | Better Auth's short-lived values, keyed by a generic `identifier`: password-reset tokens and OAuth authorization codes. No user FK — standalone. | none |
| `oauth_client` | Instance | An OAuth client of Spantail's authorization server (Better Auth's OAuth provider, which owns these tables). Two kinds. An **MCP client** is created the first time it asks for authorization, from its Client ID Metadata Document: `client_id` is the document's HTTPS URL (`client_discovery_id` set), `name` its `client_name`. An **OAuth app** is registered by an instance admin for the REST API: `reference_id = "instance"` (it belongs to the instance, not to the admin; `user_id` null), a random `client_id`, and `grant_types` telling its kind — a server app (`authorization_code`, `refresh_token`; `client_secret_basic`, its secret stored encrypted with the instance secret) or a script app (the device-code grant and `refresh_token`; public, no secret). `scopes` are those the app may request. Deleting an app deletes its grants, tokens, device authorizations, and resource links in the same batch. | `user` (owner, unused by Spantail; set null on delete) |
| `oauth_resource` | Instance | A protected resource tokens are issued for: `/mcp`'s identifier (`<base URL>/mcp`) and the REST API's (`<base URL>/api/v2`), seeded from the server's configuration. | linked to clients through `oauth_client_resource` |
| `oauth_client_resource` | Instance | Which resources a client may request a token for: `/mcp` for an MCP client, `/api/v2` alone for an OAuth app. | `oauth_client`, `oauth_resource` (cascade) |
| `device_code` | Instance | A device authorization a script app started (the OAuth device authorization grant), owned by Better Auth's device-authorization plugin: the device and user codes, the person who opened the code (`user_id`), `status` (`pending` / `approved` / `denied`), the requested `scope` (narrowed to what the person allowed), `oauth_client_id`, and the `resources` the tokens will be bound to. Lives 10 minutes. Allowing it records the person's grant (`oauth_consent`) in the same batch. | `user`, `oauth_client` (cascade) |
| `oauth_consent` | User | A user's grant to a client — an **allowed app** (`connected-apps` in the API): the scopes they allowed on the consent screen (or on the device verification page, for a script app) (`read` / `write` / `admin`, plus `offline_access`), `last_used_at`, Spantail's own column, touched when a token issued under it is accepted, and `access` (`all` / `selected`), Spantail's own column for the grant's [access](./permissions.md#credential-access): with `selected` it reaches what its `oauth_consent_access` rows name. A new grant defaults to `selected` with no rows — nothing — until Spantail records the user's choice. One per (user, client). A token is accepted only while its grant exists; revoking the app deletes the grant together with every token issued to that client for that user. Listed with the user's signed-in devices. | `user`, `oauth_client` (cascade) |
| `oauth_consent_access` | User | One workspace or project an allowed app's grant is limited to, when its `access` is `selected`: `workspace_id` and `project_id` — null for the whole workspace (its projects added later and its work without a project included). | `oauth_consent`, `workspaces`, `projects` (cascade) |
| `oauth_access_token` | User | An opaque access token (`spantail_oat_…`, one hour), stored as its SHA-256 hash. `resources` is the resource it is bound to; `scopes` are those the user allowed when it was issued (narrowed at use by the grant's current scopes). | `user`, `oauth_client`, `oauth_refresh_token` (cascade); `session` (set null) |
| `oauth_refresh_token` | User | A refresh token (`spantail_ort_…`, 30 days), issued when the client asked for `offline_access`; rotated on use. Hashed. | `user`, `oauth_client` (cascade); `session` (set null) |
| `oauth_client_assertion` | Instance | Replay protection for `private_key_jwt` client assertions (unused by MCP clients, which are public clients). | none |
| `instance_settings` | Instance | Singleton row by convention (`id = "singleton"`, enforced in application code): email delivery, the sign-in methods (Google, GitHub, and `password_enabled`, on by default), and the Google self-join domains. There is no switch for agent activity: nothing is captured until a user signs in on a device or issues an environment token, so each user opts in for themselves. | none |
| `user_invitations` | Instance | Pending email invitations; may grant admin or template-author on accept. | invited by `user` (cascade) |

## Domain: Workspaces & work

The organizational structure and the core human-work unit.

Schema: [`apps/web/src/db/schema/domain.ts`](../apps/web/src/db/schema/domain.ts) ·
Core types: [`apps/web/src/core/workspace.ts`](../apps/web/src/core/workspace.ts), [`project.ts`](../apps/web/src/core/project.ts), [`work-entry.ts`](../apps/web/src/core/work-entry.ts)

```mermaid
erDiagram
    workspaces ||--o{ workspace_members : "has"
    user ||--o{ workspace_members : "member of"
    workspaces ||--o{ projects : "contains"
    projects ||--o{ project_members : "has"
    user ||--o{ project_members : "member of"
    workspaces ||--o{ work_entries : "scopes"
    projects |o--o{ work_entries : "optionally groups"
    user ||--o{ work_entries : "authors"
```

| Entity | Scope | Purpose | Key relationships |
|---|---|---|---|
| `workspaces` | Workspace | Organizational unit (department, team, or client) and the primary membership scope — not an isolated tenant (users can belong to several, and reports can span them). Has accent color, optional logo. Timezone is a per-user concept, not a workspace one. | contains projects, members, entries |
| `workspace_members` | Workspace | Membership and role: `owner` / `admin` / `member`. PK (workspaceId, userId). | joins `workspaces` and `user` |
| `projects` | Workspace | A workspace subdivision. Status `active` / `archived`; slug unique per workspace. Told apart by its icon: the uploaded image (`iconUrl`, stored in R2 like the workspace logo), or else the name's initial on the project color (`hue`), which charts also use for the project. | belongs to `workspaces` (cascade) |
| `project_members` | Project | Binary membership (no per-project role), managed by workspace admins. | joins `projects` and `user` |
| `work_entries` | Project / Workspace | Human-logged work: `entryDate`, `durationMinutes`, description, tags, `source`, plus any number of GitHub issues and pull requests (`work_entry_github_links`, separate from tags) and linked AI agent sessions (`work_entry_agent_entries`). Only its author edits or deletes it, links included. | author `user`; denormalized `workspaceId`; optional `projectId` (set null on project delete) |

## Domain: Agent activity

The vocabulary is the
[glossary](https://github.com/spantail/docs/blob/main/src/content/docs/guides/glossary.md).

**Agent activity** is the record of what AI did — thinking and working — captured mechanically,
whether a person ran the agent directly or through one of their bots. Its unit is the **AI agent
session** (shown in the app as agent activity). It answers whose it is (a user, always), with
what (one of the user's agents, and the product it ran), for which work (a workspace and project,
or Other), how much (tokens and agent time), and with what result (references such as branches
and PRs). Human time stays a separate, self-reported record: [work entries](#domain-workspaces--work).
For a session a person starts directly, both can be recorded: the person's time as a work entry
and the agent's as the session.

Schema: [`apps/web/src/db/schema/agent-sessions.ts`](../apps/web/src/db/schema/agent-sessions.ts), [`tokens.ts`](../apps/web/src/db/schema/tokens.ts), [`credential-access.ts`](../apps/web/src/db/schema/credential-access.ts) (`device_access`) ·
Core types: [`apps/web/src/core/agent-session.ts`](../apps/web/src/core/agent-session.ts), [`agent-session-ingest.ts`](../apps/web/src/core/agent-session-ingest.ts), [`ai-agent.ts`](../apps/web/src/core/ai-agent.ts), [`token.ts`](../apps/web/src/core/token.ts), [`connect.ts`](../apps/web/src/core/connect.ts)

```mermaid
erDiagram
    user ||--o{ ingest_token : "owns (one per signed-in device or environment)"
    ingest_token ||--o{ agent_session : "carried (kept after revoke)"
    user ||--o{ ai_provider_account : "owns"
    ai_provider_account ||--o{ agent : "registered as (one per product)"
    user ||--o{ agent : "owns (an unknown agent per product)"
    user ||--o{ bot : "owns (by the name it claims)"
    agent_session }o--|| user : "user"
    agent_session }o--|| agent : "ran as"
    agent_session }o--o| bot : "bot (if any)"
    agent_session }o--o| workspaces : "destination (absent in Other)"
    agent_session }o--o| projects : "optional project"
    agent_session |o--o{ agent_session : "subagents (Codex), one level deep"
    agent_session ||--o{ agent_event : "one per model call"
    work_entries }o--o{ agent_session : "linked (m:n)"
```

| Entity | Scope | Purpose | Key relationships |
|---|---|---|---|
| Agent (`ai_agents`) | User | What a user has work done through. An agent is **registered from one of the user's AI provider accounts for one product** — the two are distinct, like a class and its instance — belongs to the user, not to a workspace, and is used across workspaces. Agent activity is filtered and totalled per agent, and tokens are not added up across agents ([Totals stay per agent](#quantities-title-and-references)). An agent's name and product are visible to everyone who can see its activity. It is unique per (user, product, account). For a subscription (a **seat**), the account is the Claude account for Claude Code, whatever organization its contract is with, and the ChatGPT workspace's account id for Codex; API-key use (Bedrock and Vertex included) is one agent per product, kept apart from seats, however many keys are used: neither OTel nor the agents' local records report which API key was used, so there is no data to tell several keys apart. Each user has one **unknown agent** per product, which takes activity whose account is not known, including the sessions carried over from V1; a session moves from it to a better-known agent (an API-key agent, then a seat) once its account becomes known, never back. Once it has a seat's agent it stays with it, even if its user continues it under another account. Codex logins sharing a ChatGPT workspace share its account id and are one agent. Only the name its user gives it is stored (`name`, null when none); otherwise its name is built for display from the product and the kind, in English in every locale — "Claude Code" for a seat ("Claude Code 2" for a later seat of the same product, by registration), "Claude Code - API" for API-key use, "Claude Code - Unknown" for the unknown agent — and never shows anything about the account, the plan included. Its color is picked from its id, so nothing is stored. Its user renames it under Settings → Agents, where the account's details are shown; no token total is shown there, and seats are never totalled across products. | `user`; its AI provider account |
| AI provider account | User | What an agent runs on — a subscription account (a seat) or an API key. **Recognized from the activity that arrives and registered automatically**; users never add one. Belongs to a user, not a workspace. It is not a table of its own: it is the agent's `account_key` — `seat:<account id>`, `api_key`, or `unknown` — and the facts each session reports (`agent_sessions.provider_account`). The plan is not part of the key; it is kept per session, and the account's details (account id, plan, organization) are visible only to its user. The app never calls it an "account". Confirmed with real data: a Claude Code subscription reports its account uuid and plan over OTel, and its transcript the account uuid; a Codex ChatGPT sign-in reports its workspace's account id over OTel, and its session files the same id and the plan. API-key use is told by rule: Claude Code activity with account facts but no account uuid, and Codex activity whose auth mode is an API key, go to the API-key agent. For Claude Code the rule depends on `anthropic.provider`, an attribute it sends over OTel but does not document (checked with 2.1.347 for an API key, Bedrock, and Vertex; Console sign-in is not checked), so API-key activity that arrives only by the re-read goes to the unknown agent. | `user` |
| Product | none (an attribute) | The AI coding tool — Claude Code, Codex. An attribute of each AI agent session (`agent_sessions.product`), not a record; an agent is fixed to one product, so all its sessions share it. | named by every AI agent session and agent |
| Bot | User | The collective term for agents that act autonomously and proactively, such as an Orca bot. A bot's activity is part of its user's agent activity: the bot belongs to its user, **not to a workspace**, and can work across workspaces. Its activity goes where any other activity would (see [Destination](#destination-workspace-and-project)); run in a project's directory, or naming its destination, it shows as that project's bot. A bot with no user (a team bot) is not supported. **A bot is recognized by the name it claims** when its session is reported through the hooks endpoint (`botName`, kept on the session as `agent_sessions.claimed_bot_name`), and is its user's (user, name). It is not a table of its own: a bot has nothing to store beyond its name, since there is no rename and stopping a bot means revoking the ingest token it sends with. Activity that arrives only over OTel cannot claim a bot. A bot names its destination with the same explicit destination hooks send (`workspaceId` / `projectId`). Everyone who can see a session sees its bot name. | `user` (through its sessions) |
| AI agent session (`agent_sessions`) | Project / Workspace / User (Other) | One run of an agent — the top-level unit; there is no "run" grouping several sessions. Subagents started inside it are rolled into it; a Codex subagent keeps a row of its own that is part of it (`topLevelSessionId`, see [Codex subagents](#codex-subagents)). Carries: its user (always — the column stays nullable only because tightening it would rebuild the table, which D1 cannot do safely); the ingest token it arrived through; its agent and product; a bot, if any; a workspace and optional project, or **Other**; the facts of where it ran (repository remote URL, branch) and other references (PRs, issues); a title; `startedAt`/`endedAt`; tokens; agent time; and the work entries it is linked to. It is identified by its user, product, and the id its product gave it (`productSessionId`, column `product_session_id`; Claude Code's `session.id`, Codex's `conversation.id`). Sessions are separated per user: the same product used by two users never mixes. | `user`; agent; optional bot; optional `workspaceId` / `projectId` |
| Agent event (`agent_session_events`) | Follows its session | One model call within a session — scoped like its session — carrying its model, its token usage, the facts listed under [Model calls](#model-calls), and the ingest token it arrived through. Read only as part of its session. | its session |
| Signed-in device / ingest token (`user_ingest_tokens`) | User | One row per signed-in device. Its ingest token (`tokenHash`) is a write-only credential for sending agent activity; it cannot read anything. A signed-in device also holds a **device API token** (`apiTokenHash`, prefix `spantail_dat_`): the CLI's credential for every other API call (its commands and `spantail mcp`), acting as the user with the scopes ticked when the sign-in was allowed (`scopes`: `read` / `write` / `admin`) and within its [access](./permissions.md#credential-access) (`access`: `all`, or `selected` and its `device_access` rows; both null for an environment token), and unable to reach the session-only endpoints. Both are issued together, stored only as hashes, share `lastUsedAt`, and stop together when the device is revoked or its user disabled. There is one kind of ingest token, issued in two ways (`kind`): when the user [signs in on a device](#ingest-paths-and-who-a-session-belongs-to) (`machine`) — one per device, shared by every agent on it, labelled with the name the client reports (`machineName`), with a device API token, and without expiry — or, for an environment where nobody can sign in such as CI, by the user in Settings (`environment`, an **environment token**): labelled by the user (stored in `machineName`), it expires after 30, 90 (the default), or 365 days, or never (`expiresAt`), and an expired one is rejected like a revoked one; it has no device API token (`apiTokenHash` is null), so it only sends. Each plaintext is shown once at issue. The user's **signed-in devices** list both so they can be revoked; revoking stops one — both its tokens — at once but keeps the row (`revokedAt`), so the sessions that began on that device can still be found and deleted. An environment token is independent of bots. | `user`; recorded on every AI agent session and event it carried |
| Device access (`device_access`) | User | One workspace or project a signed-in device is limited to, when its `access` is `selected`: `workspace_id` and `project_id` — null for the whole workspace. Kept when the user loses the membership (it reaches nothing until the membership returns); removed with the workspace or project. | `user_ingest_tokens`, `workspaces`, `projects` (cascade) |
| Sign-in request (`connect_requests`) | none (short-lived) | A pending request to sign in on a device: the client holds a device code (stored only as its hash) and the user allows the request in the browser by its short user code. It expires after 10 minutes. Allowing it records the scopes and access the user chose (`scopes`, `access`). The device's ingest token and device API token are minted when the client polls the allowed request, so their plaintext is never stored; the request is consumed at that point. | allowing `user`; optional device (by its ingest token) it replaces |
| `work_entry_agent_entries` | Workspace (via parents) | The many-to-many link between work entries and AI agent sessions (`agentSessionId`; the table keeps its V1 name). A link is the user's own: only their own sessions in the entry's workspace can be linked, and reading the links never shows a session the viewer could not read otherwise. The entry's author changes them at any time after the entry is created, as a whole set on update; anyone else only reads them. | joins `work_entries` and `agent_sessions` (cascade on both sides) |

### Ingest paths and who a session belongs to

Every session has a user, and it is decided by the **ingest token** that carried it — the user
who signed in on the device — never by a value the client claims. Account ids or emails an agent
reports never identify the Spantail user; they only tell which of the user's agents ran the
session. A bot named by the client belongs to the same user.

A device nobody has signed in on sends nothing, and the user is told that the device is not
signed in. Borrowing a signed-in device records the activity as the signed-in user's until the
sign-in is switched.

A shared server is treated like a PC: whoever signs in on it, the activity is theirs. Activity not
tied to a user is not captured. An environment where nobody can sign in is captured
with an **environment token** the user issues in Settings and places in that environment — the
same write-only kind, so its activity is the user's, its agent is decided by the AI provider
account, and its destination by the usual rules. It sends over OTel only (no hooks), so it
carries no title, branch, bot name, or explicit destination. Whether the GitHub App picks up the
results of environments that cannot hold a token is decided in #320.

**Which device sent it.** Every AI agent session and agent event records the ingest token it
arrived with. The reference is never cascaded or nulled when the token is revoked, so after a
device is lost or stolen its user revokes the token and can still find, and delete, the sessions
that began on that device. A session keeps the token it first arrived with, so what the device
added to a session begun elsewhere is not among them.

The sources within those paths:

- **OpenTelemetry (primary).** Spantail has an OTLP endpoint. It accepts Claude Code's logs and
  metrics and Codex's logs; traces are not accepted. Both agents' OTel output carries tokens
  per model call, the model, the session id, the start, and the AI provider account. Claude
  Code's also carries agent time and the repository remote URL (but not the branch); Codex's
  carries neither agent time nor any repository fact. Neither marks a session's end. What each
  agent's export maps to is listed under [OTel GenAI mapping](#otel-genai-mapping). The endpoint
  is `/api/otlp` — an exporter appends `/v1/logs` and `/v1/metrics` — and takes OTLP/HTTP
  JSON or protobuf, optionally gzip-compressed.
- **Hooks (supplement).** Facts OTel lacks: the bot name, an explicit workspace, the title, the
  branch, and the end. For Codex, a session-start hook also reports the repository URL and
  branch, and turn-boundary hooks report the turn durations its agent time is derived from.
  Hooks and the re-read send to one agent-neutral endpoint, `POST /api/v2/ingest/agent-sessions`,
  with an ingest token; its schema is strict and has no free-form content field. A claimed bot
  name is kept as reported on the session (`claimedBotName`) and is the session's
  [bot](#domain-agent-activity).
- **Re-read (backfill).** Re-reading the agent's local session record — Claude Code's
  transcript and the records beside it of the model calls it lacks (its subagents' and
  compactions'), Codex's session files — fills in what did not arrive. Neither agent
  keeps a failed export on disk or sends it later (Claude Code only retries a batch a few times
  within the process, on HTTP 429/502/503/504), so whatever is exported while Spantail is
  unreachable is lost to OTel, and the re-read is the **required** backfill, not an optional
  one. It also supplies Codex's repository facts and turn durations. Claude Code's transcript
  carries no agent time, so its re-read restores tokens, start and end, branch, and title, but
  not agent time: a session whose metrics were lost keeps the agent time that did arrive.
  A Codex subagent has a session file of its own, which is sent when it stops; the session's own
  hooks also look for the files of its subagents and send what is missing of them.
  A forked Claude Code session's transcript starts with a copy of the original's calls; they are
  left to the session that made them, which Claude Code names on each copied call (seen in
  2.1.347; a copy without that name is counted in both sessions).

  The client sends a session's calls and turns oldest first, 300 per request, and stops at the
  first request that fails: a Codex re-read is the authority up to its latest call (see
  Idempotency below), so nothing may be sent past a gap. It keeps on the device how far each
  session was sent under the current sign-in, and the next hook continues from there. Everything is
  sent again when a session ends and when it goes on after that, when a Codex session is resumed,
  and whenever the kept position no longer matches the local record. So what the server lost or
  dropped after accepting it — a deleted session, or activity in an archived workspace — comes back
  at that point, not with the next call. Each Codex subagent is sent by the same rules, with a
  position of its own, so a failure in one holds back no other. `spantail status` shows whether the
  last send succeeded.

Each product's own names (`claude_code.*`, `codex.*`) are mapped to Spantail's vocabulary **on the
server**; clients stay thin, and supporting another product means adding a server-side mapping.
Conversation content that reaches the OTLP endpoint is never stored.

**Signing in on a device.** One sign-in per device (`spantail signin`, the CLI) writes the
OTLP destination and credentials into each agent's **user** settings — Claude Code's
`~/.claude/settings.json` (the OTel `env`, `otelHeadersHelper`, and the Stop and SessionEnd
hooks), and Codex's `config.toml` (`otel.exporter` and `otel.headers_helper`, which Codex runs from
0.174.0) and `hooks.json` (SessionStart, Stop, SubagentStop, and SessionEnd); both agents ignore a
repository's own OTel settings. The user's own hooks are kept. The CLI does the work for both agents; Claude Code's
plugin is optional and adds only skills, agents, and an MCP server. Every hook runs
`spantail hook <product>`, which re-reads the session's local record
and sends its facts in the background, and does nothing on a device that is not signed in.
Codex runs a new hook only after its user trusts it (`/hooks` in Codex); until then its sessions
arrive over OTel only, each subagent as a session of its own. `spantail signout`
revokes the device, both tokens (`DELETE /api/v2/connection`, the one revoke an
ingest token can do: its own device), and removes what signing in wrote.

- **Sign-in.** Signing in is Spantail's own flow with a short code (not OAuth), so it also works on a
  headless or remote device. The client starts a sign-in request with the device's name and shows a
  short code; the user opens `/connect` in a browser, signs in, checks that the code matches,
  and allows it; the client polls and receives the device's new ingest token and device API
  token exactly once, and keeps both in one file readable only by the user. The device API
  token stays with the CLI: hooks and the header helper use only the ingest token. A client
  signing in again presents its current ingest token, whose device is revoked when the new one is
  issued, so the device is listed once; without it, the earlier token stays listed until the user revokes it.
  A client checks its token with `GET /api/v2/connection`, and tells the user the device is not
  signed in when that is rejected.

- **Credentials.** By default the agent obtains the authorization header from the Spantail CLI
  through the agent's header-helper setting, so the ingest token is never written into a settings
  file. Only where no CLI is available (CI, for example) is the token written as a static header.
  While the helper fails, nothing is exported.
- **Existing OTel settings.** Each agent exports a signal to one destination. When signing in
  finds OTel already configured — in managed settings or launch-time environment variables
  (which override user settings) or in user settings — it stops and points to fanning out to
  Spantail from the existing collector instead. Only a configuration that exists solely in user
  settings may be overwritten, and only after the user explicitly confirms. Organizations that
  already collect OTel fan out from their collector to Spantail. Before a token is
  issued, the CLI checks Claude Code's managed settings, the environment it runs in, and the
  user settings' `OTEL_*` exporter, endpoint, and header variables and `otelHeadersHelper`; and
  Codex's managed configuration and an `[otel]` table in its user `config.toml`.
- **Taking effect.** Settings apply to sessions started afterwards. A running session, and an
  agent's long-running process (a desktop app or IDE extension), must be restarted.

Covered: Claude Code and Codex running on a local machine or a shared server signed in by the
user whose activity it is, or in an environment such as CI that holds an ingest token the user
issued (an environment token); and that user's bots, which claim a name and, optionally, a
destination through the hooks. Not covered, and a known gap in the record: activity with no user,
environments that can hold no token (such as vendor-run reviews; whether the GitHub App picks
up their results is decided in #320), Codex in the cloud, Claude Code in the cloud (see below),
other cloud agents with no public way to export their activity, other
agents (Cursor, Copilot, …), and bots that call models themselves rather than through Claude
Code or Codex. Their outcomes (PRs, branches) can still be picked up through the GitHub
integration.

Claude Code in the cloud (Claude Code on the web) was validated with Claude Code 2.1.339: a cloud
environment can reach Spantail and can hold the user's environment token as a network secret (the
environment's proxy adds the `Authorization` header), but the Claude Code it runs sends no
telemetry to an endpoint the user configures — the environment's `OTEL_*` variables do not reach
it, and neither does an `env` block a setup script writes into its user settings. It stays a
known gap until Claude Code exports from the cloud.

### Codex subagents

Codex reports every subagent under a conversation id of its own, and nothing in its OTel export says
which session started it; its hooks and session files do. Claude Code reports its subagents within
the session, so this is about Codex only (checked with Codex 0.177.4).

- **A subagent's row refers to its top-level session** (`agent_sessions.top_level_session_id`), at
  any depth: Codex's `SubagentStop` hook and session files name the top-level session, not the one
  that started the subagent, so the reference is always one level deep and the immediate parent is
  not recorded. The client sends it as `topLevelProductSessionId`; the server looks it up among the
  sessions of the same user and product only, and follows it one step when it names a subagent. A
  subagent never changes its top-level session, and a session that has subagents never becomes one.
- **It is not a session of its own anywhere.** No list, count, total, report, link, or API response
  shows it, and its id answers 404. It keeps its row because a Codex re-read replaces provisional
  calls per session file (see Idempotency below).
- **Tokens**: the top-level session's are the sum of the stored model calls of it and all its
  subagents, added at ingest in the same transaction. A subagent's row holds the sum of its own.
- **Agent time** is the top-level session's own. It already spans the subagents it waited for, and a
  subagent's session file starts with a copy of the earlier turns of the session that started it.
- **Start and end** take the subagents in: one can end after its session does.
- **Destination**: a subagent has none. Its workspace, project, and `destination_source` stay empty,
  its calls' workspace too, and the top-level session's apply. Moving that session moves nothing
  else, and deleting it deletes its subagents.

The order of arrival does not matter. When a subagent is reported before its top-level session, that
session is created at once, in Other, and is completed and placed when it reports itself. When OTel
reported the subagent first, it is a session in Other until a hook names its top-level session; then
its tokens and the work entries linked to it go over to that session, and a workspace its user had
assigned it to no longer applies. A subagent whose top-level session is never named — hooks not
trusted, or an environment without hooks — stays a session of its own. Nothing is added for a
subagent of a session in an archived workspace.

### Model calls

A session's model calls are read one by one with `GET /api/v2/agent-sessions/:id/calls`, oldest
first and paginated (`limit`, up to 1,000, and `offset`), by whoever can read the session. The SDK,
the CLI (`spantail sessions calls`), and MCP (`list_agent_session_calls`) return the same; the web
app does not show them. A Codex session's list includes its subagents' calls, so the tokens of the
whole list are the session's tokens (except a session migrated from V1 with totals but no calls).
Calls at the same time are ordered by their request id.

Besides its time, model, and tokens, a call keeps what its agent reported of the following. A fact
that was not reported is null — unknown, never 0 — as are all of them for calls stored before they
were kept.

| Fact | Claude Code | Codex |
|---|---|---|
| `reasoningOutputTokens` — part of the output tokens | transcript `output_tokens_details.thinking_tokens` | OTel `reasoning_token_count`, session file `reasoning_output_tokens` |
| `effort` | OTel and transcript `effort` | OTel `model_reasoning_effort`, session file: the `effort` of the call's turn |
| `serviceTier` — in the AI provider's own words | transcript `service_tier` | OTel `service_tier`, session file: the thread settings at that point. Fast mode is `priority`. The export leaves the ordinary tier out, which the session file calls `default` |
| `speed` — `standard`, or `fast` in fast mode | OTel `speed` (its `normal` is stored as `standard`, the transcript's word), transcript `speed` | never; fast mode is a service tier |
| `subagentId` — null for the session's own calls | OTel `agent_id`, transcript `agentId` | not stored: the id of the subagent's conversation, from [its own row](#codex-subagents) |
| `durationMs` | OTel `duration_ms`, retries included | never |
| `timeToFirstChunkMs` | OTel `ttft_ms` | OTel `ttft_ms` |

**The time to first chunk cannot be compared between products.** Claude Code measures from the
start of the request to the first event of the response; Codex from when the response starts to be
received to its first output item.

Cost and the split of cache writes by lifetime are not kept. The facts were checked with Claude Code
2.1.347 and Codex 0.177.4; an older version reports fewer of them.

### Destination: workspace and project

The destination is decided **on the server**. The client only reports facts — which repository
the agent ran in (remote URL, branch) — and the session keeps those facts, so a destination can
be corrected later. Destinations follow these rules automatically; assigning a session by hand
(from Other only) is the exception.

1. **Explicit choice wins.** A link file in the repository or a launch-time setting (such as an
   environment variable) names the workspace (and project). This is how a repository without a
   remote, or a bot running outside any repository, names its workspace. A named project must
   belong to the named workspace.
2. **Otherwise the linked repository decides.** A GitHub repository linked to a project names that
   project (and so its workspace), by the record in
   [`github_repo_mappings`](#domain-github-integration) — the same, single one the GitHub
   integration uses. It is linked once for the whole team: no per-clone or per-person setup, and
   worktrees without a link file land in the same place as long as the remote URL matches. The
   match is by `owner/repo` name, and a rename on GitHub is not followed by itself (see
   [GitHub integration](#domain-github-integration)).
3. **The user must be a member.** A session is never placed in a workspace its user is not a
   live member of. Workspace membership is the whole check — project access is not — and an
   archived workspace counts as no destination: it rejects every write, and a session with a
   user is never rejected, so it goes to Other instead. An explicit destination that
   fails the check (or names a project of another workspace) sends the session to Other;
   the linked repository is not consulted in its place, since the client chose otherwise.
4. **Otherwise the session goes to Other.** Sessions are not rejected. A repository linked to no
   project, a repository linked to a workspace the user is not a member of, and a session outside
   any repository all go to **Other**: ordinary activity outside any workspace, not a state to fix.
   It is visible only to its user, counted in no workspace's aggregates or reports, and shown next
   to the user's workspaces on the Agent activity page. A session leaves Other in three ways, all
   from its user:
   - **A link file** its user adds, for sessions reported afterwards.
   - **Linking its repository** from the session (Agent activity page): this links
     it to a project (rule 2), under the same permissions as anywhere else — an instance admin or an
     admin of the project's workspace, and only for a repository linked to no project yet. Their
     own past sessions of that repository that are in Other with no explicit destination move
     with it, each only into a workspace they are a member of (rule 3); no other user's past
     sessions move. Every member's later sessions of it follow the link at ingest.
   - **Assigning only this session**: its user moves one of their own sessions in Other to a
     workspace they are a live member of, with an optional project of that workspace
     (`destinationSource = assigned`). Ingest never moves it again.

Repository facts can arrive after the session does — Codex reports them only through a hook and
the re-read — so a session with no explicit destination stays in Other until they arrive,
and its destination is then resolved again.

When the destination is decided: when the session is created, once more when its repository URL
first arrives, and whenever an explicit destination is reported (which replaces any destination but
one its user assigned). An explicit destination is resolved again each time it is reported, and a
session already placed moves with all its past activity: resumed after its user left the named
workspace, or after the named project was deleted, it goes to Other. Each session records how its destination was decided (`destinationSource`:
`explicit`, `mapping` for a linked repository, or `assigned` by its user); ingest never moves a
session its user assigned. Otherwise a re-sent or backfilled batch does not resolve a session again, so
linking a repository applies to sessions created afterwards only, and a repository someone else
links never moves a user's activity out of Other. The one exception is a repository linked from
Other, which also moves the past sessions of it of the person who linked it (rule 4). A session
whose workspace is archived after it was placed stays as it was: what arrives for it is dropped
(accepted, so the exporter does not retry, but not stored), since an archived workspace is
read-only.

Repositories a user does not want recorded at all can be excluded on the client, and their
sessions are never sent — **for Claude Code only**: the repository's untracked
`.claude/settings.local.json` turns its OTel exporters off (unless managed settings or the
launch environment set them), and the hooks and the re-read check the same setting — either
`OTEL_LOGS_EXPORTER` or `OTEL_METRICS_EXPORTER` set to `none` — and send nothing for that
repository either — the exclusion covers every ingest path, not only OTel.
Codex ignores a repository's OTel settings, so a Codex session cannot be excluded per
repository; its sessions are sent and resolved like any other.

### Quantities, title, and references

- **Tokens** per model and per kind (input, output, cache read, cache write).
- **Agent time**: the total time the agent was responding or running tools. Time spent waiting for a
  person is excluded, except a Codex turn's wait for approval (below). Claude Code: the sum of the
  `claude_code.active_time.total` metric with `type=cli` (tool execution and model responses;
  `type=user` is keyboard time and is not counted). Codex: the sum of turn durations, from hooks
  or the re-read of its session files — Codex's export has no per-session time. A Codex turn's
  duration is its wall time from start to completion (`task_complete`'s `duration_ms`), so it
  includes time spent waiting for approval: a known Codex limitation. Subagents' turns are not added.
  Validated (Claude Code 2.1.336, interactive session, local OTel only):
  `claude_code.active_time.total` with `type=cli` does not include time spent waiting for a
  permission prompt (a ~58 s wait added no data point), and parallel subagents are counted once,
  not overlapping: in each export interval the reported time stays below the interval's
  wall-clock length while two subagents' model calls overlapped. The value runs lower than the
  summed model-call durations, so agent time is the metric as reported and reads as a lower bound
  of the agent's working time.
- **Agent time is stored in milliseconds** (`agentTimeMs`) — unlike other durations, which are
  integer minutes — because a session's agent time is often seconds, and is unknown (null) until
  the agent reports it.
- **Start and end** timestamps. Elapsed time is not stored as a quantity; it is computed for
  display. No OTel export marks a session's end, so the end is the last event's time or the end
  a hook reports. A rough estimate of human time, when needed, can be computed from event timestamps.
- **Unknown is not zero.** A quantity the agent did not report (agent time lost with an OTel
  export, for example) is unknown (null), and aggregates never add it as 0.
- **Totals stay per agent.** Tokens are never summed across agents, with two exceptions: a
  project's daily and per-member charts, which show trends, and the total of an issue or pull
  request ([GitHub integration](#domain-github-integration)). The Agent activity page shows one
  agent's input and output tokens at a time, per workspace (Other included), per agent, and per
  bot, with a picker where several agents contributed; a session's day is the local day it started
  on in the viewer's timezone. Its drill-downs list the sessions behind each card, each with its
  own tokens. Session counts are not shown there; they appear in a workspace's Home, a project's
  tabs, and the signed-in devices list.
- **No money and no quota usage.** Spantail core carries no currency (see
  [`open-core.md`](./open-core.md)). Usage as a percentage of a plan's quota is not recorded
  either — token totals per agent are shown instead.
- **Title**: one line, up to 200 characters, **recorded by default**; the user can turn it off
  with an account preference (`user.recordAgentSessionTitles`), which ingest enforces: while it
  is off, a reported title is dropped on arrival. Turning it off stops recording new titles and
  keeps stored ones. A reported title that has a line break or is longer than 200 characters is
  dropped, never cut, so no part of a multi-line summary is stored.
  It comes from the session name the agent gave itself or the plan title — extracted
  mechanically, with no extra inference. Its visibility is the session's: the title of a
  session in Other is visible only to its user.
- **Outcomes** are references — branches, PRs, issues — kept on the session as
  `branches` (distinct branch names) and `refs` (distinct opaque references such as
  `github:owner/repo#123`), each at most 20 values of up to 200 characters. Counts such as lines
  or commits are not recorded.
- **Never ingested**: conversation text, tool input and output, multi-line summaries, and source
  code (see [`security.md`](./security.md) §2).

### OTel GenAI mapping

Agent telemetry follows the [OTel GenAI semantic conventions](https://github.com/open-telemetry/semantic-conventions-genai)
loosely — the conventions are still in Development status and both Claude Code and Codex emit
their own names, so Spantail stores its own vocabulary and borrows the concepts and attribute
names without hard-coding their enums. The correspondence:

| Spantail | OTel semconv | Notes |
|---|---|---|
| AI agent session | conversation (`gen_ai.conversation.id`) | A real client identifier (Claude Code's `session.id`, Codex's `conversation.id`), never a synthesized one |
| agent event | a `chat` operation (`gen_ai.operation.name`) | One model call; Claude Code's `claude_code.api_request`, Codex's `codex.sse_event` of kind `response.completed` with output tokens |
| product (Claude Code, Codex) | no term | The tool appears only as the service (`service.name`); `gen_ai.provider.name` names the model provider (`anthropic`, `openai`) |
| bot | closest: `gen_ai.agent.name` | An application-given, human-readable name |
| subagent | no term | Claude Code's and Codex's `agent_id` identifies a **subagent** inside the session, not an agent; it is rolled into the session |
| AI provider account | no term | Taken from the attributes the agent reports about its account |
| event model | `gen_ai.request.model` / `gen_ai.response.model` | One field; the response model when the source reports it |
| `usage.inputTokens` | (part of `gen_ai.usage.input_tokens`) | Spantail keeps the provider's **disjoint** buckets and `totalTokens` = sum of all four; OTel's `input_tokens` *includes* the cache buckets — convert with `input_tokens = inputTokens + cacheCreationTokens + cacheReadTokens` |
| `usage.cacheCreationTokens` / `cacheReadTokens` | the cache-write / cache-read input-token attributes | Same values; only the containment semantics differ (see above) |
| `usage.outputTokens` | `gen_ai.usage.output_tokens` | |
| a call's `reasoningOutputTokens` | `gen_ai.usage.reasoning.output_tokens` | Part of the output tokens in both |
| a call's `serviceTier` | the OpenAI service-tier attributes | |
| a call's `timeToFirstChunkMs` | `gen_ai.response.time_to_first_chunk` | Milliseconds here, seconds there |

Where each agent's facts come from:

| Fact | Claude Code | Codex |
|---|---|---|
| Session id | `session.id` (logs and metrics) | `conversation.id` (logs) |
| Tokens per model and kind | log event `claude_code.api_request` — not the `claude_code.token.usage` metric, which has no id to deduplicate a re-sent batch | log event `codex.sse_event` (`response.completed`); its input count includes cached tokens — and is read as including cache-write tokens too, as OpenAI counts every prompt token as input (Codex has not been seen reporting a cache write) — so input = `input_token_count` − `cached_token_count` − `cache_write_token_count`, floored at 0. A completion with no output tokens is not counted (see below). The re-read of its session files (`token_usage_record`) supersedes it (see below) |
| Agent time | metric `claude_code.active_time.total`, `type=cli` | completed turn durations from hooks or the re-read |
| Start | first event, or the `claude_code.session.count` metric | log event `codex.conversation_starts` (Codex leaves the record time unset; every Codex time is its `event.timestamp` attribute) |
| End | last event, or a hook | last event, or a hook |
| Repository URL | `vcs.repository.url.full` (enabled by signing in), or a hook | session-start hook, or the re-read |
| Branch | hook, or the re-read | hook, or the re-read |
| Title | hook | hook, or its local thread name |
| Subagents | `agent_id` and `query_source=subagent` within the session | a conversation of its own over OTel; a hook, or the re-read, names its top-level session |
| AI provider account | the account and organization attributes it reports | the account id and auth mode it reports |

Each AI agent session id is its own session: Claude Code's `/clear` starts a new `session.id`, and
so a new session.

**Idempotency.** A Claude Code model call is keyed by (user, `session.id`, `request_id`); its OTel
event and its re-read carry the same request id, so they merge instead of
duplicating: whichever comes second fills in the [facts](#model-calls) still unknown, and the call
keeps the earlier of the two times, which differ by milliseconds. Tokens are not added again, and a
call that would not change is not written. Claude Code's agent-time metric is a delta with no id, but a re-sent batch repeats
each data point with the same interval, so each `type=cli` data point — delta temporality only;
a collector's cumulative conversion is ignored rather than double-counted — is kept once per (user,
`session.id`, interval start, interval end) in `agent_session_time_samples`, and the session's
agent time is their sum. A session's tokens and agent time always equal the sum of these stored
rows: what a request says about a session is stored in one transaction, whatever its size, and adds
only the rows that were new, so a re-sent batch never double-counts and a failed one leaves nothing
behind. The session's start only moves earlier and its end only later. Codex's export has no
per-call id, so for Codex the re-read of its session files is **authoritative**: when it arrives, it
replaces that session's OTel-derived usage. An OTel-derived Codex model call is stored as a
provisional event whose request id is `otel:` followed by its event time (`codex.sse_event` carries
no id of its own; the `otel:` prefix is reserved and rejected from any other source), and a re-read
call is keyed by the `response_id` Codex's session file records. The session keeps the time of its
latest re-read call (`reread_through`): a re-read deletes the provisional events at or before it and
takes their tokens off the session's, and a provisional event that arrives later for that time is not
stored. So the re-read replaces what OTel reported up to it in either arrival order, and calls after
it stay provisional until the next re-read.

The re-read call takes over one fact of the provisional call it replaces, the time to first chunk,
which Codex's session file lacks. Codex writes both records from the same completion, the export
first and the file a few milliseconds later (0 to 25 ms in about 140 calls against a mock API), and
a conversation makes one call at a time. So the two are matched only when the re-read call is the
first one since the provisional call, at most one second later, with the same model and the same four
token counts — and only when no other provisional call matches it and no other re-read call within a
second has the same model and tokens. Otherwise the fact stays unknown; nothing is guessed. The
re-read call keeps the time of the provisional call it was matched with (`otel_timestamp`, 0 when
there were several), so that another candidate arriving later takes the value back, and the result
is the same in any order. This relies on the client sending a session's calls oldest first.

A `response.completed` with no output tokens is not a
model call: over HTTP, Codex reports each completion twice, first without its token counts, and over
WebSocket it reports the warm-up of each connection, which generates nothing. No attribute marks a
warm-up, and Codex's session file does not record it; were a real call ever to have no output, the
re-read would still add it. Codex's agent time is the sum of its **completed** turns
(`task_complete` in its session file, with Codex's own `duration_ms`), stored in
`agent_session_time_samples` keyed by the turn's start and end; a hook and a later re-read report
the same completed turn with the same bounds, so it is counted once.
**Hook facts** — from hooks or the re-read, repeated or out of order — merge into the session
per field: the start only moves earlier and the end only later; the title, claimed bot name,
and repository URL take the last value received; a reported branch or reference is added to the
session's distinct `branches` or `refs` (in order of first appearance, up to 20 each); a call
that omits a fact leaves it unchanged. A stale out-of-order call is corrected by the next hook or re-read,
which reports the latest state.

**AI provider account facts.** Ingest stores the account facts an agent reports as they arrive,
merged per field — from OTel, for Claude Code the account and organization attributes
(and two it does not document, `anthropic.provider` and, when present, the plan in
`anthropic.plan`), for Codex the account id and auth mode (no plan name); from the re-read, the
`account` the client read from the session record (Claude Code's transcript `accountUuid`; Codex's
`creator_account_id` and `rate_limits.plan_type`). They decide the session's
[agent](#domain-agent-activity) (`aiAgentAccountKey` in `apps/web/src/core`), never its user.

Event `attributes`. The server reads only the attributes it knows and drops every other one —
including content-bearing ones (prompts, tool input and output) that an exporter may send. An event's
`attributes` hold one key, `app.version` (the agent's version, from OTel or the re-read). The
repository remote URL, normalized to host and path (see [`security.md`](./security.md) §1), and the
branch are kept on the session, and the request id is a column of its own; the working directory is
not stored.

Dropped attributes include, besides prompts and responses, Claude Code's `tool_parameters`,
`tool_input`, and raw API bodies, and Codex's `codex.tool_result` `arguments` and `output` — the
shell command and the start of its output, which Codex exports in clear by default.

Transcript content and source code are never ingested — only usage and bounded metadata (the OTel
content-capture guidance and [`security.md`](./security.md) §2 both demand this).

### Migration from V1

**Work entries and reports are never lost.** Saved and sent reports keep the content they were
rendered with (`report_content` is an immutable snapshot), so a model change does not alter them.
V1's agent activity is less critical: V1 was used only for dogfooding and demos, so the migration
changes some of it and drops what has no place in V2 (below). The risk to work entries and reports is
a table rebuild on D1, which can cascade deletes, so the migrations rebuild no table but the one that
links work entries to sessions.

V2 carries V1 AI agent sessions over (migrations `0020`–`0024`; the upgrade steps are in
[`deploy.md`](./deploy.md#upgrading-to-v200)).

- Each V1 session (`agent_entries`) becomes an AI agent session with the same id, so its
  `work_entry_agent_entries` links keep pointing at it. It keeps its user, workspace, project,
  `startedAt`, and references; its `endedAt` is the V1 end, or the start plus the V1 duration
  when the session never ended. Its product is Claude Code, and it goes to its user's unknown agent
  for Claude Code (registered by migration `0026`); its bot is none, and its destination
  `explicit` — it stays in its V1 workspace even without a repository reference.
- Its first V1 repository is kept, normalized like a newly reported one (an SSH remote becomes
  `https`, credentials, query and fragment are dropped, a URL that is not `http(s)` is dropped);
  further repositories are dropped. Branches and references are copied.
- The V1 description is dropped: it is not a one-line title, so the title stays empty.
- Agent time stays empty: V1 active time includes human time, so it is not copied into agent time.
- The session's model calls (`agent_events`) are copied into `agent_session_events`, keyed by
  Claude Code's request id — the key V2 ingest uses, so a later re-read does not count a call
  twice — or `v1:<message id>` when a call has none or shares one with an earlier call. Only the
  `app.version` attribute is kept, and `costUsd` is dropped. Calls of a V1 session with no
  session row are not carried over. The session's tokens are added up from the copied calls, or
  taken from the V1 totals when the session had no calls (the summary path). A V1 total with no
  per-kind count has no V2 shape, so such a session's tokens are unknown rather than 0.
  Copied totals stay until the session's own calls arrive, which replace them.
- V2 identifies a session by (user, product, external session id), while V1 allowed the same
  session id under two agents of one user. The earliest such session keeps its id; each later
  one becomes `<session id>~v1:<V1 id>`.
- Registered agents and per-agent tokens (Agent Access Tokens) are removed: `agent_tokens` and
  `instance_settings.agents_enabled` are dropped, and a request presenting an Agent Access Token
  answers `410 gone`.
- The links between work entries and sessions (`work_entry_agent_entries`) are repointed to
  `agent_sessions` by `0025`, which rebuilds only the link table: work entries and sessions are
  never touched. A link to a session that no longer exists is not copied.
- The V1 tables (`agents`, `agent_entries`, `agent_events`) are dropped by `0034`. Nothing
  references them, so the drop cascades nowhere: work entries, reports, sessions, and the links
  between them are untouched. Check the carry-over before the drop runs: on a dry run that stops at
  `0033` (see [`deploy.md`](./deploy.md#upgrading-to-v200)).
- The V1 plugin and the V1 agent endpoints stop in `v2.0.0` (see
  [`conventions.md`](./conventions.md#architecture-invariants)).

## Domain: GitHub integration

The bring-your-own GitHub App (each instance registers its own via the App Manifest flow) and
the server-side state that turns `@spantail` comments and `#N` log-work calls into work entries.

Schema: [`apps/web/src/db/schema/github.ts`](../apps/web/src/db/schema/github.ts) ·
Core types: [`apps/web/src/core/github/api.ts`](../apps/web/src/core/github/api.ts)

```mermaid
erDiagram
    github_app_config ||..o{ github_installations : "webhooks maintain"
    projects ||--o{ github_repo_mappings : "linked repositories"
    workspaces ||--o{ github_repo_mappings : "denormalized scope"
    user ||--o| github_identities : "linked GitHub account"
    work_entries ||--o| work_entry_github_refs : "logged from (repo, issue#)"
    work_entries ||--o{ work_entry_github_links : "carries issues and PRs"
    work_entry_github_links }o..o| github_items : "facts from GitHub (repo, number)"
```

| Entity | Scope | Purpose | Key relationships |
|---|---|---|---|
| `github_app_config` | Instance | The BYO App's credentials, one row (`id = "singleton"`); its existence is the "enabled" flag. Secrets (private key as PKCS#8 DER, webhook secret, OAuth client secret) are AES-GCM encrypted at rest (see [`security.md`](./security.md) §9); `clientId` is public. | standalone |
| `github_installations` | Instance | Where the App is installed (account login/type, suspended state). Maintained solely by `installation` webhooks; installed repos are **not mirrored** — the settings UI lists them live from the GitHub API. | keyed by GitHub's `installationId` |
| `github_repo_mappings` | Workspace | A repository linked to a project (repo → project): the single source of truth for project resolution (clients hold no project id) — for GitHub-logged work and for an AI agent session's [destination](#destination-workspace-and-project). Keyed by the lowercased `repoFullName` (unique instance-wide); the numeric `repoId` is present for installation-sourced rows, and filled in for others by their first `@spantail` comment. A rename on GitHub is **not followed by itself**: the stored name, here and on work entries, changes only when an `@spantail` comment made after the rename is processed and matches the `repoId`. Sessions keep the name they arrived with, and a device whose remote still has the old name keeps sending it; a new session whose name differs from the stored one, with no explicit destination, goes to Other. Survives App/installation removal — that is degraded mode. | `projects` / `workspaces` (cascade) |
| `github_identities` | User | GitHub account ↔ Spantail user, 1:1 both ways, keyed by the immutable numeric GitHub user id (login is a display cache). Established via the App's user-authorization OAuth flow, so ownership is verified. Attribution-only — never a sign-in method. | `user` (cascade) |
| `work_entry_github_refs` | Workspace (via parent) | (repo, issue#) provenance of a GitHub-logged entry, one row per such entry; via the unique `commentId`, webhook redelivery idempotency (`commentId` is null for plugin-logged entries). The issue is also written to `work_entry_github_links`. | `work_entries` (cascade, PK) |
| `github_items` | Instance | GitHub's facts about an issue or pull request — kind (`issue` / `pull_request`), title, and state (`open` / `closed` / `merged`) — keyed like `work_entry_github_links` (lowercased full name, number). A cache: the App's `issues` and `pull_request` webhooks keep it current for linked repositories, and an item without a row is fetched once through the App when a screen shows it (a few per request). Nothing is stored without the App. | standalone |
| `work_entry_github_links` | Workspace (via parent) | The GitHub issues and pull requests a work entry carries, several per entry, separate from tags: (`repoFullName` lowercased, `number`). Issues and pull requests share one number space per repository, so the pair names either; whether it is an issue or a pull request, its title and its state are GitHub's, kept in `github_items`. Written by the entry dialog, the API, the CLI, MCP's `log_work`, and every GitHub-logged entry; backs the "total on this issue" running sum, which counts only entries in the workspace the repository is linked to. The full name is denormalized — not an FK to the linked repository — and changes with the linked repository's stored name. | `work_entries` (cascade); PK (entry, repo, number); indexed by (repo, number) |

A work entry can carry **several** GitHub issues and pull requests, separate from its
tags (`work_entry_github_links`), and both work entries and AI agent sessions link to them, so each
issue or pull request shows its work time and tokens (#316). On a project page an issue or pull
request is listed when a work entry or session of the period points at it, and its numbers are its
whole total in the project — every date and member — over what the viewer may read. Its tokens add
up every member's agents, as its work time adds up every member, with unknown usage counted rather
than added as 0; its panel still shows each agent's. A session counts on the day it started in the
viewer's timezone. Its kind, title, and state come from the GitHub App (`github_items`); without the
App, or before GitHub has said, it is named by its number.

AI agent sessions are linked to a work entry logged from GitHub when the entry is created
(candidates matched by the session's repository + refs/branch heuristics). The entry's author can
change the links afterwards, like any other entry's.

## Domain: Reports & distribution

A report combines a template with freely chosen filters, renders to an immutable snapshot, and is
distributed by sharing, sending, or discussing.

Schema: [`apps/web/src/db/schema/reports.ts`](../apps/web/src/db/schema/reports.ts), [`shares.ts`](../apps/web/src/db/schema/shares.ts), [`deliveries.ts`](../apps/web/src/db/schema/deliveries.ts), [`delivery-flags.ts`](../apps/web/src/db/schema/delivery-flags.ts), [`discussions.ts`](../apps/web/src/db/schema/discussions.ts) ·
Core types: [`apps/web/src/core/report.ts`](../apps/web/src/core/report.ts) (reports and templates), [`share.ts`](../apps/web/src/core/share.ts), [`delivery.ts`](../apps/web/src/core/delivery.ts), [`discussion.ts`](../apps/web/src/core/discussion.ts)

```mermaid
erDiagram
    user ||--o{ reports : "owns"
    report_templates |o..o{ reports : "format (templateId, no FK)"
    reports ||--o{ report_content : "versions"
    report_content ||--o{ report_shares : "published as"
    report_content ||--o{ report_deliveries : "delivered as"
    user ||--o{ report_shares : "minted by"
    report_content ||--o{ report_comments : "discussed in"
    report_content ||--o{ report_reactions : "reacted to"
    report_comments |o--o{ report_reactions : "reacted to"
    user ||--o{ report_deliveries : "recipient"
    user ||--o{ report_comments : "author"
    user ||--o{ delivery_flags : "flags"
```

| Entity | Scope | Purpose | Key relationships |
|---|---|---|---|
| `report_templates` | Instance | Presentation format (Markdown + Liquid). A fresh instance is seeded with the starter templates (Daily report, Weekly report, Monthly report) from `#templates` (`apps/web/src/templates`). Exactly one row is the instance default (`isDefault`, initially Daily report) — the compose fallback; it cannot be deleted or disabled. `nameTemplate` / `noteTemplate` are optional Liquid that produce a new report's initial name/note at compose time (rendered with a scope-only context: `user`, `workspaces`, `projects`, `users`, `period`). `defaultDateRange` is an optional `DateRangePreset` (`today`, `yesterday`, `last_7_days`, `last_30_days`, `this_week`, `last_week`, `this_month`, `last_month`) seeding the compose dialog's initial date range; null falls back to `today`. | optional author `user` (set null) |
| `reports` | User | Mutable report header: `templateId` + `filters` + note. Scope is a single workspace (`filters.workspaceIds === [id]`), or instance scope (`filters.workspaceIds === []`). Instance scope is owner-scoped and spans every workspace the running user belongs to, resolved to a concrete membership set only transiently to bound the entry query at render — that resolved set is **not** persisted, so the stored filter keeps the empty set (a legacy report may still hold a resolved multi-workspace set). Entries are scoped to the owner's **own** work by default: when `filters.userIds` is empty the render restricts to the owner (so the web app, which never sets `userIds`, always produces an own-only report — even an instance-scope one, even for an instance admin); the API can pass explicit `userIds` for a cross-user report, still bounded by the owner's entry access. `version` points at the current snapshot. `snapshotWorkspaceIds` freezes the workspace set the current snapshot was rendered against (alongside `snapshotProjectIds`): every membership gate on the report — owner read/edit, list redaction, the Send-to / share ACL, and the recipient pool — is bounded by this frozen scope, not the empty stored filter or live memberships, so access stays stable and cross-user snapshots are never left ungated (null on legacy rows falls back to `filters.workspaceIds`). | owner `user`; `templateId` is a `report_templates` id (no FK) |
| `report_content` | User (per report) | Immutable rendered snapshot per version: YAML front-matter + Markdown body, and the `filters` it was rendered with (null for a version rendered before they were recorded), which decide whether a credential's [access](./permissions.md#credential-access) covers that version. | belongs to `reports` (cascade) |
| `report_shares` | Content version | Public capability link over one immutable `report_content` version (no copied body — the referenced version can never change). Minted by the report owner (report screen) or a delivery recipient (Messages); `createdByUserId` is the sole ownership anchor and listings scope by (content, creator). Optional passcode (hashed), expiry, revoke; view counter. | belongs to `report_content` (cascade); creator `user` (cascade) |
| `report_deliveries` | User (recipient) | "Send to" inbox message referencing the exact immutable `report_content` version sent (email model: a later edit appends a new version and never changes what was received). One send fans out to N rows grouped by `batchId`. Title/period/body derive from the version (its front matter) at read time; legacy pre-front-matter versions fall back to the live report header. Only the sender identity (`senderName`/`senderEmail`) is frozen as columns. Deleting the report removes its deliveries through the content-version cascade. | sent version `report_content` (cascade); sender `user` (set null) + recipient `user` (cascade) |
| `delivery_flags` | User | Per-viewer star / archive / trash on a mailbox item. `scope` is `received` (a delivery id) or `sent` (a batch id) — `targetId` is **not** a FK. | belongs to `user` |
| `report_comments` | Content version | Markdown discussion on one sent `report_content` version, shared by the report owner and that version's Send-to recipients — a later edit's version starts a fresh thread. Author name frozen if the account is deleted. | belongs to `report_content` (cascade); author `user` (set null) |
| `report_reactions` | Content version | Emoji reaction on the version's body (`commentId` null) or on a comment (`commentId` set). | belongs to `report_content` (cascade); optional `report_comments`; `user` |

## Lifecycles

How the entities above come into being and flow through the system.

### Human work logging

A person logs work through any client; all five channels hit the same REST API and produce a
`work_entries` row, which records the channel in `source`. Whether it is project- or
workspace-scoped depends on `projectId`.

Every channel authors the entry as the calling human, with one exception: **bulk import**
(`POST /api/v2/work-entries/batch`) lets an **instance admin** attribute each entry to another
user by email (the `user` field), so a whole team's history can migrate in one pass. The named
account must be a member of the target workspace; non-admins can only author their own entries.
See [`permissions.md`](./permissions.md) for the bounds.

```mermaid
flowchart LR
    A["Human"] -->|"web / CLI / MCP / API / GitHub"| B["POST /api/v2/work-entries"]
    B --> C["work_entries row<br/>date · duration · description · tags · source"]
    C -->|"projectId set"| D["Project-scoped"]
    C -->|"projectId null"| E["Workspace-scoped"]
```

### Agent activity to AI agent sessions

Agent activity arrives with an ingest token (see
[Ingest paths and who a session belongs to](#ingest-paths-and-who-a-session-belongs-to)). The
server resolves the session's user from the token, maps product-specific names to Spantail's
vocabulary, resolves the destination (or sends the session to Other), and keeps the
session's aggregates current as events arrive. Events are write-only; only sessions are read.

```mermaid
flowchart TB
    OTEL["Claude Code / Codex<br/>OTel export (primary)"] -->|"ingest token"| OTLP["OTLP endpoint"]
    HOOK["Hooks (bot name, explicit workspace, title, branch)<br/>re-read of local session records (backfill)"] -->|"ingest token"| ING["Ingest API"]
    OTLP --> MAP["Map product-specific names<br/>to Spantail vocabulary"]
    ING --> MAP
    MAP --> RES["Resolve user (from the token), agent,<br/>and destination (explicit → linked repository → Other)"]
    RES --> SES["AI agent session<br/>events · tokens · agent time"]
    SES -->|"workspace resolved"| TL["Workspace timeline<br/>read beside human work"]
    SES -->|"Other"| UC["Ordinary activity outside any workspace<br/>visible only to its user"]
```

### Report generation and distribution

A report renders a template against chosen filters into an immutable, versioned snapshot. From there
it can be shared publicly, sent into inboxes, or discussed — each path references one version of the
frozen content.

```mermaid
flowchart TB
    FILT["Filters<br/>workspaces · projects · users · tags · date range"] --> RUN["Render<br/>template + filters to Markdown"]
    TPL["report_templates<br/>(Liquid)"] --> RUN
    RUN --> REP["reports (header)<br/>+ report_content (version N, frozen)"]
    REP -->|"Share (owner)"| SH["report_shares<br/>public link over one version<br/>passcode · expiry"]
    REP -->|"Send to"| DEL["report_deliveries<br/>recipient inbox (references sent version)"]
    DEL -->|"Share (recipient)"| SH
    REP -->|"Discuss"| DIS["report_comments + report_reactions"]
    DEL --> FLAG["delivery_flags<br/>star / archive / trash, per viewer"]
```

## Conventions

Cross-cutting rules that shape many tables. The authoritative statements live in
[`conventions.md`](./conventions.md) (architecture invariants) and [`permissions.md`](./permissions.md);
summarized here for the data model.

- **Dates vs timestamps.** Which column holds which concept: `work_entries.entryDate` is a **local
  date** string `YYYY-MM-DD`, frozen at write time (a manual entry can have a date with no start/end
  time); `startedAt`/`endedAt` and every other time column are **UTC** millisecond instants;
  durations are **integer minutes**. AI agent sessions are the exception — they carry **only**
  timestamps and **no** `entryDate`. The rules these columns exist to serve — timezone is per-user,
  daily aggregation needs no timezone, an AI agent session's calendar day is derived at read time — are
  stated in [`conventions.md`](./conventions.md#architecture-invariants).
- **Denormalized `workspaceId`.** Copied onto work entries, AI agent sessions, and agent events so
  membership-scoped queries never have to join through a project. The workspace is the cheap filter.
  An AI agent session in Other has none.
- **Archival vs deletion.** `archivedAt` / `status = "archived"` hide a workspace or project
  while preserving data. An **archived workspace**
  is additionally **read-only**, and hidden from the workspace switcher while remaining readable;
  [`permissions.md`](./permissions.md#principles) states which writes it rejects and what stays
  allowed. Deleting a project does **not** cascade to its entries — `projectId` is set to null,
  leaving them as unassigned history. Deleting a **workspace** does cascade: members, projects,
  work entries, and AI agent sessions/events are all removed.
  Report snapshots survive (they are user-scoped), but the deleted workspace drops out of scope
  validation, the same as losing membership. Deleting a **user** is
  for an account made by mistake: it erases their work entries, agents, AI agent sessions, inbox, and
  reports — with every version, share link, and discussion of those reports, and the copies others
  received. Someone who leaves is disabled instead, which keeps all of it.
- **Frozen snapshots.** Deliveries and shares reference an immutable `report_content` version
  instead of copying it; a delivery also freezes its sender's name and email. A later edit never
  rewrites what someone already received or published; only deleting the report or its owner removes
  it; the project ACL is captured at render time via `snapshotProjectIds`.
- **Secrets are write-once.** Ingest tokens, device API tokens, and OAuth tokens store only a
  SHA-256 hash; the plaintext is given once, at issue, and never returned. Passcodes on shares are
  KDF-hashed. See [`permissions.md`](./permissions.md) for the full secret-handling rules.

## Open points

- **Results of environments that cannot hold a token** (#320): whether the GitHub App picks them
  up.
- **If needed later**: telling several API keys apart by a label the user gives them.

## See also

- [`permissions.md`](./permissions.md) — who can read and write each resource (the access model).
- [`security.md`](./security.md) — the security threat model and Spantail-specific security invariants.
- `apps/web/src/db/schema` — Drizzle tables, the source of truth for columns and indexes.
- `apps/web/src/core` — Zod schemas, the source of truth for domain types and API shapes.
