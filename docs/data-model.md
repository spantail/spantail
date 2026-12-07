# Data model & resources

This page maps **what entities Spantail stores and how they relate** — the structural
companion to [`permissions.md`](./permissions.md), which covers **who may read and write each
resource**. Read this first to learn the shape of the data; read permissions for the access rules
layered on top.

It is a **map, not a field reference**. The single source of truth for exact columns, types, and
validation stays in code:

- **Database tables** — Drizzle schema in `packages/db/src/schema` (one file per domain).
- **Domain types & request/response shapes** — Zod schemas in `packages/core/src`.

Where this page names a table in prose or catalogs it uses the SQL name (`work_entries`), and
where it names a column it uses that column's Zod field name (`entryDate`) — noting the SQL name
too where the two differ. Enum values and identifiers borrowed from other systems (OTel, Claude
Code transcripts) keep their original spelling. The high-level diagrams group resources
informally. Where this page names a scope or role it matches the vocabulary in
[`permissions.md`](./permissions.md). All timestamps are UTC; see
[Conventions](#conventions) for the date/duration rules.

> **On the `v2` branch**, the agent-activity parts of this page —
> [Domain: Agent activity](#domain-agent-activity) and the scope and entity maps — describe the
> V2 design, which the V2 features implement one by one; open points are listed under
> [Open points (V2)](#open-points-v2). The rest of the page describes the code as it is.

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
            wsNote["settings · members · projects<br/>unassigned work entries · agent activity<br/>bots · workspace ingest tokens"]
            subgraph PROJECT["Project"]
                projNote["project members<br/>project-assigned work & agent entries"]
            end
        end
    end

    subgraph USER["User — instance-wide, self-service"]
        userNote["account · sessions · access tokens<br/>user ingest tokens · AI provider accounts<br/>unclassified AI agent sessions · reports · inbox"]
    end

    subgraph REPORT["Report"]
        repNote["shares · comments · reactions"]
    end

    USER -. "owns" .-> REPORT
```

| Scope | Resources that live here |
|---|---|
| **Instance** | `user`, `verification`, `instance_settings`, `user_invitations`, `report_templates`, `github_app_config`, `github_installations` |
| **Workspace** | `workspaces`, `workspace_members`, `projects`, unassigned `work_entries`, workspace-level AI agent sessions / events, bots, workspace ingest tokens, `github_repo_mappings`, `work_entry_agent_entries` / `work_entry_github_refs` (both follow their parents) |
| **Project** | `project_members`, project-assigned `work_entries` / AI agent sessions |
| **User** | `session`, `account`, `api_tokens`, user ingest tokens, AI provider accounts, unclassified AI agent sessions and their events, `github_identities`, `reports`, `report_content`, inbox (`report_deliveries`, `delivery_flags`), profile |
| **Report** | `report_shares`, `report_comments`, `report_reactions` |

> Two resources are **hybrid-scoped** by a nullable `projectId`: a work entry or AI agent session is
> **project-scoped** when assigned to a project and **workspace-scoped** when not (the state left
> after a project is deleted). An AI agent session has a third state: while **unclassified** it has
> no workspace and belongs to its user alone. See [`permissions.md`](./permissions.md) for what
> that means for reads.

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
    user -->|"connects a machine (user ingest token)"| ae
    ws -->|"has"| bot
    bot -->|"runs agents"| ae
    ae -. "scoped to (unless unclassified)" .-> ws
    we -. "created from (m:n)" .-> ae
    we -->|"scoped to"| ws
    user -->|"owns"| report
    report -. "picks (no FK)" .-> tpl
    report -. "filters over" .-> ws
    report -->|"fans out to"| dist
```

The five domains below give the precise relationships within each area.

## Domain: Identity & access

Accounts, authentication substrate, personal API credentials, and instance configuration.

Schema: [`packages/db/src/schema/auth.ts`](../packages/db/src/schema/auth.ts), [`tokens.ts`](../packages/db/src/schema/tokens.ts), [`instance.ts`](../packages/db/src/schema/instance.ts) ·
Core types: [`packages/core/src/user.ts`](../packages/core/src/user.ts), [`token.ts`](../packages/core/src/token.ts), [`instance.ts`](../packages/core/src/instance.ts), [`invitation.ts`](../packages/core/src/invitation.ts)

```mermaid
erDiagram
    user ||--o{ session : "authenticates"
    user ||--o{ account : "OAuth / password link"
    user ||--o{ api_tokens : "owns"
    user ||--o{ user_invitations : "invitedBy"
```

| Entity | Scope | Purpose | Key relationships |
|---|---|---|---|
| `user` | Instance | A person's account. Instance flags: `isAdmin`, `canManageTemplates`, `disabled`. Optional `timezone` (IANA, null → UTC) — the per-user lens for local dates and clock display. `recordAgentSessionTitles` (default on) — whether ingest records the user's AI agent session titles. | Root of most ownership edges |
| `session` | User | Better Auth login session. | belongs to `user` (cascade) |
| `account` | User | OAuth provider link (google, github) or password credential. | belongs to `user` (cascade) |
| `verification` | Instance | Email-verification and password-reset tokens, keyed by a generic `identifier` (the email address, in both flows). No user FK — standalone. | none |
| `api_tokens` | User | Personal access tokens for the REST API; scopes `read` / `write` / `admin`. Hashed; value shown once. | belongs to `user` (cascade) |
| `instance_settings` | Instance | Singleton row by convention (`id = "singleton"`, enforced in application code): email, social login and realtime toggles. There is no switch for agent activity — nothing is captured until a user connects a machine, so each user opts in for themselves; V1's agents toggle (`agents_enabled`) was dropped in `v2.0.0`. | none |
| `user_invitations` | Instance | Pending email invitations; may grant admin or template-author on accept. | invited by `user` (cascade) |

## Domain: Workspaces & work

The organizational structure and the core human-work unit.

Schema: [`packages/db/src/schema/domain.ts`](../packages/db/src/schema/domain.ts) ·
Core types: [`packages/core/src/workspace.ts`](../packages/core/src/workspace.ts), [`project.ts`](../packages/core/src/project.ts), [`work-entry.ts`](../packages/core/src/work-entry.ts)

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
| `projects` | Workspace | A workspace subdivision. Status `active` / `archived`; marker = color hue + shape symbol (paired so a project is identifiable by shape as well as colour, symbol defaults to `circle`); slug unique per workspace. | belongs to `workspaces` (cascade) |
| `project_members` | Project | Binary membership (no per-project role), managed by workspace admins. | joins `projects` and `user` |
| `work_entries` | Project / Workspace | Human-logged work: `entryDate`, `durationMinutes`, description, tags, `source`. | author `user`; denormalized `workspaceId`; optional `projectId` (set null on project delete) |

## Domain: Agent activity

> **V2 target state** (see the note at the top of this page). New entities are named by concept
> (bot, AI provider account, ingest token); their table and column names are set by the feature
> that adds them. Points the design leaves open are listed under
> [Open points (V2)](#open-points-v2), and items marked *derived* follow from agreed rules but
> are not yet confirmed on their own.

**Agent activity** is the record of what AI did — thinking and working — captured mechanically,
whether a person started the agent directly or a bot did. It answers who (a user, a bot, or
both), with what (an agent, on an AI provider account), for which work (a workspace and project),
how much (tokens and agent time), and with what result (references such as branches and PRs).
Human time stays a separate, self-reported record: [work entries](#domain-workspaces--work). For a
session a person starts directly, both can be recorded: the person's time as a work entry and the
agent's as the session.

Schema: [`packages/db/src/schema/agents.ts`](../packages/db/src/schema/agents.ts) ·
Core types: [`packages/core/src/agent.ts`](../packages/core/src/agent.ts), [`agent-events.ts`](../packages/core/src/agent-events.ts)

```mermaid
erDiagram
    user ||--o{ user_ingest_token : "owns (one per connected machine)"
    user_ingest_token ||--o{ agent_session : "carried (kept after revoke)"
    workspaces ||--o{ workspace_ingest_token : "issued by a workspace admin"
    workspaces ||--o{ bot : "has"
    user |o--o{ bot : "optional user (personal bot)"
    user ||--o{ ai_provider_account : "owns"
    agent_session }o--|| agent_kind : "run of (Claude Code, Codex, ...)"
    agent_session }o--o| user : "user (absent for team bots)"
    agent_session }o--o| bot : "bot (if any)"
    agent_session }o--o| ai_provider_account : "ran on (or unknown)"
    agent_session }o--o| workspaces : "destination (absent while unclassified)"
    agent_session }o--o| projects : "optional project"
    agent_session ||--o{ agent_event : "one per model call"
    work_entries ||--o{ work_entry_agent_entries : "logged from"
    agent_session ||--o{ work_entry_agent_entries : "feeds"
```

| Entity | Scope | Purpose | Key relationships |
|---|---|---|---|
| Agent | none (a kind) | The AI coding tool itself — Claude Code, Codex. **Not registered and not a record**: an agent belongs to no workspace and no user; each session simply names its agent. The set of kinds is open, not fixed to two. A session recorded from the GitHub App webhook whose agent cannot be told is recorded with the agent **unknown** (*derived*). | named by every AI agent session |
| Bot | Workspace | A named worker that takes jobs and runs agents (an Orca bot, a CI job, a vendor-run review bot on GitHub). A separate layer from agents: which agent a bot ran on is recorded per session. A bot's user is **optional**: a **personal bot** is unique per (workspace, user, name), a **team bot** per (workspace, name); the same name in another workspace is another bot. Created automatically when its first activity arrives — nobody registers it; people only rename or stop it afterwards. Personal and team bots are not separate implementations: whether a bot's sessions carry a user is decided by the ingest path (see [Ingest paths and who a session belongs to](#ingest-paths-and-who-a-session-belongs-to)). | `workspaces`; optional `user` |
| AI agent session (`agent_sessions`) | Project / Workspace / User (unclassified) | One run of an agent — the top-level unit; there is no "run" grouping several sessions (group by project, bot, references, or date instead). Subagents started inside it are rolled into it. Carries: a user and/or a bot (**at least one**); the user ingest token it arrived through, if any (see [below](#ingest-paths-and-who-a-session-belongs-to)); the agent; the AI provider account (or unknown); a workspace and optional project, or **unclassified**, and how that [destination](#destination-workspace-and-project) was decided; the facts of where it ran (repository remote URL, branch) and other references (PRs, issues); a title; `startedAt`/`endedAt`; tokens; agent time. Sessions are separated per user: the same agent used by two users never mixes. | optional `user`; optional bot; agent; optional AI provider account; optional `workspaceId` / `projectId` |
| Agent event (`agent_session_events`) | Follows its session | One model call within a session — workspace- or project-scoped like its session, and user-scoped while the session is unclassified — carrying its model and token usage and, like its session, the user ingest token it arrived through. Write-only: only session aggregates are read. | its session |
| AI provider account | User | The contract an agent runs on — a subscription seat or an API key. Belongs to a **user, not a workspace** (one seat serves work in several workspaces). Users sharing one contract each get their own record; they are never merged. Registered automatically under the user the first time it is seen, recording the provider-reported id, the kind (subscription seat or API key) and the plan name; the user may add a display name later. A session whose account cannot be obtained records it as unknown, and the activity is kept. Used to show token usage per contract; usage against a plan's quota is not recorded. | `user` |
| Ingest token | User / Workspace | A write-only credential for sending agent activity; it cannot read anything. Two kinds — there is no per-agent token. A **user ingest token** (`user_ingest_tokens`) belongs to a user and is issued for one machine when it [connects](#ingest-paths-and-who-a-session-belongs-to): one per machine, shared by every agent on it, labelled with the machine name the client reports (`machineName`), and without expiry. Its user revokes it; revoking stops it at once but keeps the row (`revokedAt`), so what the machine sent stays attributable to it. A **workspace ingest token** is issued by a workspace admin, belongs to no person, and is meant for bots — not for sessions a person starts (*derived*). | `user` or `workspaces`; a user ingest token is recorded on every AI agent session and event it carried |
| Connect request (`connect_requests`) | none (short-lived) | A pending request to connect a machine: the client holds a device code (stored only as its hash) and the user approves the request's short user code in the browser. It expires after 10 minutes. The user ingest token is minted when the client polls the approved request, so its plaintext is never stored; the request is consumed at that point. | approving `user`; optional user ingest token it replaces |
| `work_entry_agent_entries` | Workspace (via parents) | Provenance link (m:n): which AI agent sessions a human work entry was logged from. Written when a work entry is created from selected sessions; read back by `GET /api/v1/work-entries/:id/agent-entries` (the entry dialog's session summary), ACL-filtered so a link never widens visibility. PK (workEntryId, agentEntryId). Unchanged from V1. | joins `work_entries` and AI agent sessions (cascade on both sides) |

### Ingest paths and who a session belongs to

Whether a session has a user is decided by the **path** that carried it, never by a value the
client claims. Account ids or emails an agent reports never identify the Spantail user; they only
record which AI provider account was used.

| Path | User on the session | Bot | Quantities |
|---|---|---|---|
| User ingest token | The token's user — always. A claimed value cannot remove it; bots named on this path get the same user. | The name the client claims, if any | Tokens and agent time |
| Workspace ingest token | None. The session belongs to the token's workspace. | The name the client claims | Tokens and agent time |
| GitHub App webhook | None | The GitHub bot account name | Unknown |

So a session started directly by a person has a user; one started by a personal bot has a user
and a bot; one started by a team bot has only a bot. A machine that has not connected sends
nothing, and the user is told that the machine is not signed in. Borrowing a connected machine
records the activity as the signed-in user's until the sign-in is switched.

**Which machine sent it.** Every AI agent session and agent event that arrives with a user ingest
token records that token. The reference is never cascaded or nulled when the token is revoked, so
after a machine is lost or stolen its user revokes the token and can still find what that
machine sent.

The sources within those paths:

- **OpenTelemetry (primary).** Spantail has an OTLP endpoint. It accepts Claude Code's logs and
  metrics and Codex's logs; traces are not accepted. Both agents' OTel output carries tokens
  per model call, the model, the session id, the start, and the AI provider account. Claude
  Code's also carries agent time and the repository remote URL (but not the branch); Codex's
  carries neither agent time nor any repository fact. Neither marks a session's end. What each
  agent's export maps to is listed under [OTel GenAI mapping](#otel-genai-mapping). The endpoint
  is `/api/v2/otlp` — an exporter appends `/v1/logs` and `/v1/metrics` — and takes OTLP/HTTP
  JSON or protobuf, optionally gzip-compressed.
- **Hooks (supplement).** Facts OTel lacks: the bot name, an explicit workspace, the title, the
  branch, and the end. For Codex, a session-start hook also reports the repository URL and
  branch, and turn-boundary hooks report the turn durations its agent time is derived from.
  Hooks and the re-read send to one agent-neutral endpoint, `POST /api/v2/ingest/agent-sessions`,
  with a user ingest token; its schema is strict and has no free-form content field. Until bots
  exist, a claimed bot name is kept as reported on the session (`claimedBotName`).
- **Re-read (backfill).** Re-reading the agent's local session record — Claude Code's
  transcript, Codex's session files — fills in what did not arrive, as in V1. Neither agent
  keeps a failed export on disk or sends it later (Claude Code only retries a batch a few times
  within the process, on HTTP 429/502/503/504), so whatever is exported while Spantail is
  unreachable is lost to OTel, and the re-read is the **required** backfill, not an optional
  one. It also supplies Codex's repository facts and turn durations. Claude Code's transcript
  carries no agent time, so its re-read restores tokens, start and end, branch, and title, but
  not agent time: a session whose metrics were lost keeps the agent time that did arrive.
- **GitHub App webhook.** A pull-request review by a bot account is recorded as that bot's
  AI agent session: which bot reviewed which PR, and when. No quantities can be obtained, so tokens
  and agent time are unknown.

Each agent's own names (`claude_code.*`, `codex.*`) are mapped to Spantail's vocabulary **on the
server**; clients stay thin, and supporting another agent means adding a server-side mapping.
Conversation content that reaches the OTLP endpoint is never stored.

**Connecting a machine.** One sign-in per machine writes the OTLP destination and credentials
into each agent's **user** settings — Claude Code's `~/.claude/settings.json` and Codex's
`config.toml`; both agents ignore a repository's own OTel settings.

- **Sign-in.** Connecting is a device-authorization flow, so it also works on a headless or
  remote machine. The client starts a connect request with the machine's name and shows a
  short code; the user opens `/connect` in a browser, signs in, checks that the code matches,
  and approves; the client polls and receives a new user ingest token exactly once. A
  reconnecting client presents its current token, which is revoked when the new one is issued,
  so the machine is listed once; without it, the earlier token stays listed until the user
  revokes it. A client checks its token with `GET /api/v2/connection`, and tells the user the
  machine is not connected when that is rejected.

- **Credentials.** By default the agent obtains the authorization header from the Spantail CLI
  through the agent's header-helper setting, so the ingest token is never written into a settings
  file. Only where no CLI is available (CI, for example) is the token written as a static header.
  While the helper fails, nothing is exported.
- **Existing OTel settings.** Each agent exports a signal to one destination. When connecting
  finds OTel already configured — in managed settings or launch-time environment variables
  (which override user settings) or in user settings — it stops and points to fanning out to
  Spantail from the existing collector instead. Only a configuration that exists solely in user
  settings may be overwritten, and only after the user explicitly confirms. Organizations that
  already collect OTel fan out from their collector to Spantail.
- **Taking effect.** Settings apply to sessions started afterwards. A running session, and an
  agent's long-running process (a desktop app or IDE extension), must be restarted.

Covered: Claude Code and Codex running on a local machine or a self-hosted server, including a
team's CI and shared servers; bots of any kind, through a generic way to claim a name and,
optionally, a workspace (a launch-time environment variable or a config file in the bot's
folder); and vendor-run PR reviews on GitHub, outcome only. Not covered, and a known gap in the
record: Codex in the cloud, other cloud agents with no public way to export their activity, other
agents (Cursor, Copilot, …), and bots that call models themselves rather than through Claude
Code or Codex. Their outcomes (PRs, branches) can still be picked up through the GitHub
integration. Claude Code in the cloud is an [open point](#open-points-v2).

### Destination: workspace and project

The destination is decided **on the server**. The client only reports facts — which repository
the agent ran in (remote URL, branch) — and the session keeps those facts, so a destination can
be corrected later. The steps below apply to sessions with a user; sessions without one follow
the rules after the list.

1. **Explicit choice wins.** A link file in the repository or a launch-time setting (such as an
   environment variable) names the workspace (and project). This is how a repository without a
   remote, or a bot running outside any repository, names its workspace. A named project must
   belong to the named workspace.
2. **Otherwise the repository mapping decides.** The server maps repository → project (and so
   its workspace) with [`github_repo_mappings`](#domain-github-integration) — the same, single
   mapping the GitHub integration uses. It is set once per repository for the whole team: no
   per-clone or per-person setup, and worktrees without a link file land in the same place as
   long as the remote URL matches.
3. **The user must be a member.** A session is never placed in a workspace its user is not a
   live member of. Workspace membership is the whole check — project access is not — and an
   archived workspace counts as no destination: it rejects every write, and a session with a
   user is never rejected, so it arrives unclassified instead. An explicit destination that
   fails the check (or names a project of another workspace) leaves the session unclassified;
   the mapping is not consulted in its place, since the client chose otherwise.
4. **Otherwise the session is unclassified.** Sessions are not rejected. A repository missing
   from the mapping, a repository mapped to a workspace the user is not a member of, and a
   session outside any repository all arrive as **unclassified**: visible only to their user,
   counted in no workspace's aggregates or reports, and kept until the user assigns a workspace
   (and optionally a project) — at which point the session becomes that workspace's activity.

Repository facts can arrive after the session does — Codex reports them only through a hook and
the re-read — so a session with no explicit destination stays unclassified until they arrive,
and its destination is then resolved again.

When the destination is decided: when the session is created, once more when its repository URL
first arrives, and whenever an explicit destination is reported (which replaces one the mapping
decided). Each session records how its destination was decided (`destinationSource`: explicit,
mapping, or assigned by its user); ingest never moves a session its user assigned. A re-sent or
backfilled batch does not resolve a session again, so a change to the mapping applies to sessions
created afterwards only; a user's earlier unclassified sessions stay theirs to assign, and
someone else's mapping change never exposes them. A session whose workspace is archived after it was placed
stays as it was: what arrives for it is dropped (accepted, so the exporter does not retry, but
not stored), since an archived workspace is read-only.

Repositories a user does not want recorded at all can be excluded on the client, and their
sessions are never sent — **for Claude Code only**: the repository's untracked
`.claude/settings.local.json` turns its OTel exporters off (unless managed settings or the
launch environment set them), and the hooks and the re-read check the same setting and send
nothing for that repository either — the exclusion covers every ingest path, not only OTel.
Codex ignores a repository's OTel settings, so a Codex session cannot be excluded per
repository; its sessions are sent and resolved like any other.

Sessions **without a user** are never unclassified — there is nobody to show them to:

- From a workspace ingest token: the session always belongs to the token's workspace — never
  another one, whatever workspace the client claims — with a project when the mapping provides
  one (*derived*).
- From the GitHub App webhook: the destination comes from the mapping, and a review in a
  repository missing from the mapping is **not recorded** — the one exception to "never reject".

### Quantities, title, and references

- **Tokens** per model and per kind (input, output, cache read, cache write), as in V1.
- **Agent time**: the total time the agent was responding or running tools, excluding time spent
  waiting for a person's input or approval. It replaces V1's active time (consecutive gaps of
  ≤ 15 minutes summed), which also counted human time. Claude Code: the sum of the
  `claude_code.active_time.total` metric with `type=cli` (tool execution and model responses;
  `type=user` is keyboard time and is not counted). Codex: the sum of turn durations, from hooks
  or the re-read of its session files — Codex's export has no per-session time. A Codex turn's
  duration is its wall time from start to completion (`task_complete`'s `duration_ms`), so it
  includes time spent waiting for approval: a known Codex limitation.
- **Agent time is stored in milliseconds** (`agentTimeMs`) — unlike other durations, which are
  integer minutes — because a session's agent time is often seconds, and is unknown (null) until
  the agent reports it.
- **Start and end** timestamps. Elapsed time is not stored as a quantity; it is computed for
  display. No OTel export marks a session's end, so the end is the last event's time or the end
  a hook reports. A rough estimate of human time, when needed, can be computed from event timestamps.
- **Unknown is not zero.** A session whose quantities cannot be obtained (a review recorded from
  the GitHub App webhook) records tokens and agent time as unknown (null), and aggregates never add it
  as 0: a total sums only the sessions whose quantity is known, reports how many were left out,
  and is itself unknown when none is known (`GET /api/v2/agent-sessions/summary`).
- **No money and no quota usage.** `costUsd` is removed; Spantail core carries no currency (see
  [`open-core.md`](./open-core.md)). Usage as a percentage of a plan's quota is not recorded
  either — token totals per AI provider account are shown instead.
- **Title**: one line, up to 200 characters, **recorded by default**; the user can turn it off
  with an account preference (`user.recordAgentSessionTitles`), which ingest enforces: while it
  is off, a reported title is dropped on arrival. Turning it off stops recording new titles and
  keeps stored ones. A reported title that has a line break or is longer than 200 characters is
  dropped, never cut, so no part of a multi-line summary is stored.
  It comes from the session name the agent gave itself or the plan title — extracted
  mechanically, with no extra inference. Its visibility is the session's: an unclassified
  session's title is visible only to its user.
- **Outcomes** are references — branches, PRs, issues — as in V1, kept on the session as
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
| agent event | a `chat` operation (`gen_ai.operation.name`) | One model call; Claude Code's `claude_code.api_request`, Codex's `codex.sse_event` of kind `response.completed` |
| agent (Claude Code, Codex) | no term | The tool appears only as the service (`service.name`); `gen_ai.provider.name` names the model provider (`anthropic`, `openai`) |
| bot | closest: `gen_ai.agent.name` | An application-given, human-readable name |
| subagent | no term | Claude Code's and Codex's `agent_id` identifies a **subagent** inside the session, not an agent; it is rolled into the session |
| AI provider account | no term | Taken from the attributes the agent reports about its account |
| event model | `gen_ai.request.model` / `gen_ai.response.model` | One field; the response model when the source reports it |
| `usage.inputTokens` | (part of `gen_ai.usage.input_tokens`) | Spantail keeps the provider's **disjoint** buckets and `totalTokens` = sum of all four; OTel's `input_tokens` *includes* the cache buckets — convert with `input_tokens = inputTokens + cacheCreationTokens + cacheReadTokens` |
| `usage.cacheCreationTokens` / `cacheReadTokens` | the cache-write / cache-read input-token attributes | Same values; only the containment semantics differ (see above) |
| `usage.outputTokens` | `gen_ai.usage.output_tokens` | |

Where each agent's facts come from:

| Fact | Claude Code | Codex |
|---|---|---|
| Session id | `session.id` (logs and metrics) | `conversation.id` (logs) |
| Tokens per model and kind | log event `claude_code.api_request` — not the `claude_code.token.usage` metric, which has no id to deduplicate a re-sent batch | log event `codex.sse_event` (`response.completed`); its input count includes cached tokens — and is read as including cache-write tokens too, as OpenAI counts every prompt token as input (Codex has not been seen reporting a cache write) — so input = `input_token_count` − `cached_token_count` − `cache_write_token_count`, floored at 0. The re-read of its session files (`token_usage_record`) supersedes it (see below) |
| Agent time | metric `claude_code.active_time.total`, `type=cli` | completed turn durations from hooks or the re-read |
| Start | first event, or the `claude_code.session.count` metric | log event `codex.conversation_starts` (Codex leaves the record time unset; every Codex time is its `event.timestamp` attribute) |
| End | last event, or a hook | last event, or a hook |
| Repository URL | `vcs.repository.url.full` (enabled by connecting) | session-start hook, or the re-read |
| Branch | hook, or the re-read | hook, or the re-read |
| Title | hook | hook, or its local thread name |
| Subagents | `agent_id` and `query_source=subagent` within the session | — |

Each AI agent session id is its own session: Claude Code's `/clear` starts a new `session.id`, and
so a new session, as in V1.
| AI provider account | the account and organization attributes it reports | the account id and auth mode it reports |

**Idempotency.** A Claude Code model call is keyed by (user, `session.id`, `request_id`); its OTel
event and its transcript re-read carry the same request id, so they merge instead of
duplicating. Claude Code's agent-time metric is a delta with no id, but a re-sent batch repeats
each data point with the same interval, so each `type=cli` data point — delta temporality only;
a collector's cumulative conversion is ignored rather than double-counted — is kept once per (user,
`session.id`, interval start, interval end) in `agent_session_time_samples`, and the session's
agent time is their sum. A session's tokens and agent time are recomputed from these stored rows
on every export, so a re-sent batch never double-counts; its start only moves earlier and its
end only later. Codex's export has no per-call id, so for Codex the re-read of its session files is
**authoritative**: when it arrives, it replaces that session's OTel-derived usage. An
OTel-derived Codex model call is stored as a provisional event whose request id is `otel:`
followed by its event time (`codex.sse_event` carries no id of its own; the `otel:` prefix is
reserved and rejected from any other source), and a re-read call is keyed by the
`response_id` Codex's session file records. After every Codex write, from either path, the
provisional events at or before the session's latest re-read call are deleted, so the re-read
replaces what OTel reported up to it in either arrival order, and calls after it stay
provisional until the next re-read. Codex's agent time is the sum of its **completed** turns
(`task_complete` in its session file, with Codex's own `duration_ms`), stored in
`agent_session_time_samples` keyed by the turn's start and end; a hook and a later re-read
report the same completed turn with the same bounds, so it is counted once.
**Hook facts** — from hooks or the re-read, repeated or out of order — merge into the session
per field: the start only moves earlier and the end only later; the title, claimed bot name,
and repository URL take the last value received; a reported branch or reference is added to the
session's distinct `branches` or `refs` (in order of first appearance, up to 20 each); a call
that omits a fact leaves it unchanged. A stale out-of-order call is corrected by the next hook or re-read,
which reports the latest state.

**AI provider account facts.** Ingest stores the account facts an agent reports as they arrive —
for Claude Code the account, organization, and provider attributes (and an undocumented plan
attribute, `anthropic.plan`, when present); for Codex the account id and auth mode (no plan
name). How they become an AI provider account and how its plan name is shown is settled by the
feature that adds AI provider accounts.

Event `attributes` keys. The server keeps only metadata keys it knows and drops every other
attribute — including content-bearing ones (prompts, tool input and output) that an exporter may
send — so nothing outside the list below is stored. Kept values are bounded on write and read
defensively:

| Key | Source | Origin |
|---|---|---|
| `vcs.ref.head.name` | branch (hook or re-read) | OTel semconv (VCS) |
| `vcs.repository.url.full` | repository remote URL, normalized to host and path (see [`security.md`](./security.md) §1) | OTel semconv (VCS) |
| `process.working_directory` | working directory | OTel semconv |
| `app.version` | agent version | same name as Claude Code's own telemetry |
| `request.id` | request id | Spantail-specific (traceability) |

Dropped attributes include, besides prompts and responses, Claude Code's `tool_parameters`,
`tool_input`, and raw API bodies, and Codex's `codex.tool_result` `arguments` and `output` — the
shell command and the start of its output, which Codex exports in clear by default.

Transcript content and source code are never ingested — only usage and the bounded metadata
above (the OTel content-capture guidance and [`security.md`](./security.md) §2 both demand this).

### Migration from V1

V2 carries V1 AI agent sessions over; nothing is discarded except what V2 no longer models
(migrations `0019`–`0023`; the upgrade steps are in [`deploy.md`](./deploy.md#upgrading-to-v200)).

- Each V1 session (`agent_entries`) becomes an AI agent session with the same id, so its
  `work_entry_agent_entries` links keep pointing at it. It keeps its user, workspace, project,
  `startedAt`, and references; its `endedAt` is the V1 end, or the start plus the V1 duration
  when the session never ended. Its agent becomes Claude Code, its bot none, its AI provider
  account unknown, and its destination `explicit` — it stays in its V1 workspace even without a
  repository reference.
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
- V2 identifies a session by (user, agent, external session id), while V1 allowed the same
  session id under two agents of one user. The earliest such session keeps its id; each later
  one becomes `<session id>~v1:<V1 id>`.
- Registered agents and per-agent tokens (Agent Access Tokens) are removed: `agent_tokens` and
  `instance_settings.agents_enabled` are dropped, and a request presenting an Agent Access Token
  answers `410 gone`.
- The V1 tables (`agents`, `agent_entries`, `agent_events`) stay, read-only, until the V1 readers
  move to V2; nothing writes them any more.
- The V1 plugin and the V1 agent endpoints stop in `v2.0.0` (see
  [`conventions.md`](./conventions.md#architecture-invariants)).

## Domain: GitHub integration

The bring-your-own GitHub App (each instance registers its own via the App Manifest flow) and
the server-side state that turns `@spantail` comments and `#N` log-work calls into work entries.

Schema: [`packages/db/src/schema/github.ts`](../packages/db/src/schema/github.ts) ·
Core types: [`packages/core/src/github/api.ts`](../packages/core/src/github/api.ts)

```mermaid
erDiagram
    github_app_config ||..o{ github_installations : "webhooks maintain"
    projects ||--o{ github_repo_mappings : "mapped from repos"
    workspaces ||--o{ github_repo_mappings : "denormalized scope"
    user ||--o| github_identities : "linked GitHub account"
    work_entries ||--o| work_entry_github_refs : "logged from (repo, issue#)"
```

| Entity | Scope | Purpose | Key relationships |
|---|---|---|---|
| `github_app_config` | Instance | The BYO App's credentials, one row (`id = "singleton"`); its existence is the "enabled" flag. Secrets (private key as PKCS#8 DER, webhook secret, OAuth client secret) are AES-GCM encrypted at rest (see [`security.md`](./security.md) §9); `clientId` is public. | standalone |
| `github_installations` | Instance | Where the App is installed (account login/type, suspended state). Maintained solely by `installation` webhooks; installed repos are **not mirrored** — the settings UI lists them live from the GitHub API. | keyed by GitHub's `installationId` |
| `github_repo_mappings` | Workspace | repo → project: the single source of truth for project resolution (clients hold no project id) — for GitHub-logged work and, in V2, for an AI agent session's [destination](#destination-workspace-and-project). Keyed by the lowercased `repoFullName` (unique instance-wide); the numeric `repoId` (present for installation-sourced rows) self-heals the cached name across renames. Survives App/installation removal — that is degraded mode. | `projects` / `workspaces` (cascade) |
| `github_identities` | User | GitHub account ↔ Spantail user, 1:1 both ways, keyed by the immutable numeric GitHub user id (login is a display cache). Established via the App's user-authorization OAuth flow, so ownership is verified. Attribution-only — never a sign-in method. | `user` (cascade) |
| `work_entry_github_refs` | Workspace (via parent) | (repo, issue#) provenance of a GitHub-logged entry; backs the "total on this issue" running sum and, via the unique `commentId`, webhook redelivery idempotency (`commentId` is null for plugin-logged entries). | `work_entries` (cascade, PK) |

AI agent sessions are linked at log time through the existing `work_entry_agent_entries` rows: a
snapshot taken when the entry is created (candidates matched by `context.repositories` +
refs/branch heuristics), never revisited for late-arriving sessions.

## Domain: Reports & distribution

A report combines a template with freely chosen filters, renders to an immutable snapshot, and is
distributed by sharing, sending, or discussing.

Schema: [`packages/db/src/schema/reports.ts`](../packages/db/src/schema/reports.ts), [`shares.ts`](../packages/db/src/schema/shares.ts), [`deliveries.ts`](../packages/db/src/schema/deliveries.ts), [`delivery-flags.ts`](../packages/db/src/schema/delivery-flags.ts), [`discussions.ts`](../packages/db/src/schema/discussions.ts) ·
Core types: [`packages/core/src/report.ts`](../packages/core/src/report.ts) (reports and templates), [`share.ts`](../packages/core/src/share.ts), [`delivery.ts`](../packages/core/src/delivery.ts), [`discussion.ts`](../packages/core/src/discussion.ts)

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
| `report_templates` | Instance | Presentation format (Markdown + Liquid). A fresh instance is seeded with the starter catalog (Daily, Weekly, Monthly) from `@spantail/templates`. Exactly one row is the instance default (`isDefault`, initially Daily) — the compose fallback; it cannot be deleted or disabled. `nameTemplate` / `noteTemplate` are optional Liquid that produce a new report's initial name/note at compose time (rendered with a scope-only context: `user`, `workspaces`, `projects`, `users`, `period`). `defaultDateRange` is an optional `DateRangePreset` (`today`, `yesterday`, `last_7_days`, `last_30_days`, `this_week`, `last_week`, `this_month`, `last_month`) seeding the compose dialog's initial date range; null falls back to `today`. | optional author `user` (set null) |
| `reports` | User | Mutable report header: `templateId` + `filters` + note. Scope is a single workspace (`filters.workspaceIds === [id]`), or instance scope (`filters.workspaceIds === []`). Instance scope is owner-scoped and spans every workspace the running user belongs to, resolved to a concrete membership set only transiently to bound the entry query at render — that resolved set is **not** persisted, so the stored filter keeps the empty set (a legacy report may still hold a resolved multi-workspace set). Entries are scoped to the owner's **own** work by default: when `filters.userIds` is empty the render restricts to the owner (so the web app, which never sets `userIds`, always produces an own-only report — even an instance-scope one, even for an instance admin); the API can pass explicit `userIds` for a cross-user report, still bounded by the owner's entry access. `version` points at the current snapshot. `snapshotWorkspaceIds` freezes the workspace set the current snapshot was rendered against (alongside `snapshotProjectIds`): every membership gate on the report — owner read/edit, list redaction, the Send-to / share ACL, and the recipient pool — is bounded by this frozen scope, not the empty stored filter or live memberships, so access stays stable and cross-user snapshots are never left ungated (null on legacy rows falls back to `filters.workspaceIds`). | owner `user`; `templateId` is a `report_templates` id (no FK) |
| `report_content` | User (per report) | Immutable rendered snapshot per version: YAML front-matter + Markdown body. | belongs to `reports` (cascade) |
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
(`POST /api/v1/work-entries/batch`) lets an **instance admin** attribute each entry to another
user by email (the `user` field), so a whole team's history can migrate in one pass. The named
account must be a member of the target workspace; non-admins can only author their own entries.
See [`permissions.md`](./permissions.md) for the bounds.

```mermaid
flowchart LR
    A["Human"] -->|"web / CLI / MCP / API / GitHub"| B["POST /api/v1/work-entries"]
    B --> C["work_entries row<br/>date · duration · description · tags · source"]
    C -->|"projectId set"| D["Project-scoped"]
    C -->|"projectId null"| E["Workspace-scoped"]
```

### Agent activity to AI agent sessions

Agent activity arrives through one of the three ingest paths (see
[Ingest paths and who a session belongs to](#ingest-paths-and-who-a-session-belongs-to)). The
server resolves the session's user from the path, maps agent-specific names to Spantail's
vocabulary, resolves the destination (or leaves the session unclassified), and keeps the
session's aggregates current as events arrive. Events are write-only; only sessions are read.

```mermaid
flowchart TB
    OTEL["Claude Code / Codex<br/>OTel export (primary)"] -->|"user or workspace ingest token"| OTLP["OTLP endpoint"]
    HOOK["Hooks (bot name, explicit workspace, title, branch)<br/>re-read of local session records (backfill)"] -->|"user or workspace ingest token"| ING["Ingest API"]
    GH["GitHub App webhook<br/>PR review by a bot account"] --> WH["Webhook endpoint"]
    OTLP --> MAP["Map agent-specific names<br/>to Spantail vocabulary"]
    ING --> MAP
    WH --> MAP
    MAP --> RES["Resolve user (from the path)<br/>and destination (explicit → mapping → unclassified)"]
    RES --> SES["AI agent session<br/>events · tokens · agent time"]
    SES -->|"workspace resolved"| TL["Workspace timeline<br/>read beside human work"]
    SES -->|"unclassified"| UC["Visible only to its user<br/>until assigned"]
```

### Report generation and distribution

A report renders a template against chosen filters into an immutable, versioned snapshot. From there
it can be shared publicly, sent into inboxes, or discussed — each path copies or attaches to the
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
  An unclassified AI agent session has none until its user assigns it.
- **Archival vs deletion.** `archivedAt` / `status = "archived"` hide a workspace or project
  while preserving data; a bot can be stopped. An **archived workspace**
  is additionally **read-only**, and hidden from the workspace switcher while remaining readable;
  [`permissions.md`](./permissions.md#principles) states which writes it rejects and what stays
  allowed. Deleting a project does **not** cascade to its entries — `projectId` is set to null,
  leaving them as unassigned history. Deleting a **workspace** does cascade: members, projects,
  work entries, and AI agent sessions/events are all removed.
  Report snapshots survive (they are user-scoped), but the deleted workspace drops out of scope
  validation, the same as losing membership.
- **Frozen snapshots.** Deliveries freeze their rendered Markdown (and identifying metadata) at
  send time; shares reference an immutable `report_content` version instead of copying it — same
  guarantee, by construction. A later edit or account deletion never rewrites what someone already
  received or published; the project ACL is captured at render time via `snapshotProjectIds`.
- **Secrets are write-once.** API tokens and ingest tokens store only a SHA-256 hash; the plaintext is
  shown once and never returned. Passcodes on shares are KDF-hashed. See
  [`permissions.md`](./permissions.md) for the full secret-handling rules.

## Open points (V2)

The V2 design leaves these open. Each is settled by the feature that implements it; where a
draft answer exists it is a starting point, not a decision. Open points about access are
listed in [`permissions.md`](./permissions.md#open-points-v2); those about the API in
[`conventions.md`](./conventions.md#architecture-invariants).

To be validated before the feature relies on it:

- Whether Claude Code running in GitHub Actions can export OTel with a workspace ingest token.
  If not: CI records outcomes only.
- Which webhook events, and which bot account names, vendor-run reviews arrive as. If they
  differ from the assumption: revisit which events count as a review and how the bot name is
  chosen.
- Whether Claude Code in the cloud can be covered: a per-person cloud environment can hold that
  person's ingest token, the environment can reach Spantail, and hooks run in cloud sessions. If
  not: it stays out of scope and only its outcomes are recorded through the GitHub integration —
  a person's sessions are never ingested with a token shared by the team.

Derived from agreed rules, not yet confirmed on their own (marked *derived* above):

- A session recorded from the GitHub App webhook whose agent cannot be told records the agent as
  unknown.
- A workspace ingest token is for bots only, never for sessions a person starts — otherwise
  nobody could tell whose activity it is.
- A session from a workspace ingest token goes to the token's workspace, with a project when the
  mapping provides one.

To be decided when implementing:

- Whether Claude Code's `claude_code.active_time.total` with `type=cli` includes time waiting for
  a permission prompt, and whether parallel subagents are counted once or overlapping. Until
  validated in an interactive session, agent time is the metric as reported.

- The idempotency key of webhook redelivery (hook facts are settled under
  [OTel GenAI mapping](#otel-genai-mapping)), so that retries never duplicate sessions.
- Who may edit the repository mapping. Today instance admins and workspace admins edit it and
  members read it (see [`permissions.md`](./permissions.md)).
- Workspace ingest token details: issued per workspace or per bot, and how a session that claims
  no bot name is handled (a session with neither user nor bot cannot exist). Draft: one token per
  workspace; the client claims the bot name, and the token's name is used when it claims none.
- A repository arriving with a workspace ingest token whose mapping points to another
  workspace. Draft: the session goes to the token's workspace, without a project.
- What the AI provider account of a session without a user belongs to (the model assumes a
  user). Draft: the workspace.
- Which GitHub webhook events count as a review (a submitted review, a bot that only comments),
  and whether the agent is inferred from the bot account name.
- How a personal bot and a team bot with the same name in one workspace are told apart.
- How the bot is recorded on an unclassified session (a personal bot's session whose
  destination cannot be resolved). A bot is identified within a workspace, and an unclassified
  session has none yet.
- What a session's agent is when a bot runs without Claude Code or Codex (out of scope for V2).

## See also

- [`permissions.md`](./permissions.md) — who can read and write each resource (the access model).
- [`security.md`](./security.md) — the security threat model and Spantail-specific security invariants.
- `packages/db/src/schema` — Drizzle tables, the source of truth for columns and indexes.
- `packages/core/src` — Zod schemas, the source of truth for domain types and API shapes.
