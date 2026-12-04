---
title: Capturing agent activity
description: Connect a machine and capture the sessions your AI agents run.
---

Spantail can capture what your AI agents do — coding sessions, tool calls, token
usage — and surface it next to your work: on each agent's activity page, and in
the detail panel of any work entry the sessions are linked to. Activity is
captured per **session**: each session carries its own duration and token usage,
and sessions are grouped by agent.

## Connect a machine

To capture the agents on a machine, **connect** the machine once. Connecting signs the machine
in to Spantail as you and gives it its own write-only **user ingest token**. Every agent on the
machine — Claude Code and Codex — then sends its activity as yours with that token; there is no
per-agent setup. A machine that is not connected sends nothing, and Spantail's tools tell you so.

1. Start connecting on the machine with the Spantail CLI or the
   [Claude Plugin](/guides/tools/claude-plugin/). It shows a short code such as `BCDF-GHJK`
   and the address of the approval page (`https://<your-instance>/connect`). This also works on
   a remote or headless machine: open the address on any device with a browser.
2. Sign in if asked. The page shows the machine's name and the code.
3. Check that the code matches the one in your terminal, then choose **Approve**. Approve only
   a code you started yourself — approving someone else's code lets their machine send activity
   as yours.

The terminal then finishes connecting by itself. Connecting the same machine again replaces its
earlier token.

### Where the settings go

Connecting writes the OpenTelemetry destination into each agent's **user** settings — Claude
Code's `~/.claude/settings.json` and Codex's `config.toml`.

- **The token stays out of those files.** By default the agent asks the Spantail CLI for the
  authorization header each time it needs one, so the token is never written into a settings
  file, which is often synced or published with dotfiles. Only where no CLI is available (CI,
  for example) is the token written into the settings as a static header — keep such a file
  out of anything shared.
- **Settings apply to new sessions.** Restart running sessions, and restart long-running agent
  apps (a desktop app or an IDE extension), for them to start sending.
- **If OpenTelemetry is already configured,** connecting does not overwrite it. An agent sends
  each kind of telemetry to one destination, so when your organization already collects it —
  through managed settings or environment variables set at launch — connecting stops and points
  you to sending a copy to Spantail from your existing collector instead. A configuration that
  exists only in your own user settings is replaced only after you confirm it.

### Manage connected machines

**Settings → Connected machines** (under Account) lists your connected machines with when each
was connected and last used. Choose **Revoke** to disconnect one: its token stops working at
once. If a machine is lost or stolen, revoke it right away; the sessions it sent stay recorded
with the machine they came from.

Each machine also shows how many agent sessions it sent. **Delete sessions** permanently deletes
all of them — in every workspace and unclassified — after you confirm. A revoked machine stays in
the list while it still has sessions, so you can revoke a lost machine first and clean up what it
sent afterwards. Only you can delete your sessions.

## What is captured from Claude Code

Claude Code sends its activity over OpenTelemetry. From it, Spantail records each **agent
session** — one Claude Code session, with the subagents it started counted in — with:

- **Tokens** per model and kind: input, output, cache read, and cache write.
- **Agent time**: the time Claude Code spent running tools and generating responses. Time you
  spend typing is not counted. Whether time waiting for you to approve a tool is counted is not
  yet confirmed.
- **Start and end**: the first and last activity Spantail received. Claude Code does not report
  a session's end, so a session ends at its last activity.
- **The repository**, as its remote URL reduced to host and path — any credentials, query, or
  fragment in it are dropped.
- **The AI provider account** Claude Code reports — the account, organization, provider, and
  plan — recorded as reported. It never decides whose session it is: that is always the user of
  the machine's token.

OpenTelemetry does not carry everything, so the [Claude Plugin](/guides/tools/claude-plugin/)'s
hooks add:

- **The title**: the session's name, or the title of its plan — see [Session titles](#session-titles).
- **The branch** the session worked on.
- **The end**, when the session closes.
- **A bot name**, when the session was started by a bot that names itself.

`/clear` starts a new Claude Code session, and so a new agent session.

**Never stored:** prompts, responses, tool input and output, cost, your email address, and the
machine's host name — even when Claude Code is configured to export them, they are dropped when
they arrive.

### Session titles

A session's title is recorded **by default**: one line of up to 200 characters, taken as it is
from the name the session was given or its plan's title — Spantail infers nothing. A longer or
multi-line text is not recorded at all, rather than cut. The title is visible wherever the
session is: while a session is unclassified, only you see it.

To stop recording titles, turn off **Record agent session titles** in **Settings → Preferences**.
Sessions from then on are recorded without a title; titles already recorded are kept.

### When Spantail was unreachable

Claude Code does not keep activity it failed to send: what it exports over OpenTelemetry while
Spantail is unreachable — during an outage, an upgrade, or with no network — is lost to that
path. The plugin therefore **re-reads** each session's local transcript and sends what it finds,
so the session is completed later:

- Tokens, start and end, the branch, and the title are filled in. A model call that arrived both
  ways is counted once, so nothing is duplicated.
- **Agent time is not recovered.** The transcript does not record it, so a session whose metrics
  were lost keeps only the agent time that did arrive, or none.

A batch Claude Code re-sends after a temporary error is also counted once.

## What is captured from Codex

Codex sends its activity over OpenTelemetry as **logs** only. From them, Spantail records each
**agent session** — one Codex conversation — with:

- **Tokens** per model and kind: input, output, cache read, and cache write. Codex counts cached
  tokens inside its input count; Spantail splits them out, so input means the tokens that were
  not cached, as for Claude Code.
- **Start and end**: the conversation's start and the last activity Spantail received.
- **The AI provider account** Codex reports — its account id and sign-in mode — recorded as
  reported. Codex reports no plan name. As for Claude Code, the account never decides whose
  session it is.

Codex's telemetry carries neither agent time nor anything about the repository, so the hooks
connecting sets up for Codex, and a re-read of Codex's own session files, add:

- **Agent time**: the sum of the durations of the session's completed turns, as Codex records
  them. A turn still running is counted once it completes.
- **The repository and branch** the session worked in, reported when the session starts and by
  the re-read. Until they arrive the session is unclassified; once they do, its destination is
  decided again (see [Where sessions go](#where-sessions-go)).
- **The title**: the conversation's name in Codex, when it has one (see
  [Session titles](#session-titles)).
- **The end**, when the session closes.

The re-read is what Spantail trusts for Codex's tokens: Codex's telemetry gives no model call an
id, so the token counts it sends are provisional, and when the re-read of a session arrives its
counts **replace** the provisional ones it covers. A model call is never counted twice.

**Never stored:** prompts, responses, the commands Codex runs and their output (which Codex
exports in plain text by default), your email address, working directories, MCP server names,
and the machine's host name — they are dropped when they arrive.

### Known gaps for Codex

- **Agent time includes approval waits.** Codex records a turn's duration from its start to its
  end, so time a turn spends waiting for you to approve a command is counted as agent time.
- **A repository cannot be excluded for Codex.** Codex ignores telemetry settings in a
  repository, so [Stop sending from one repository](#stop-sending-from-one-repository) works for
  Claude Code only. Codex sessions in every repository are sent, and placed like any other
  session.
- **Activity Codex could not send is filled in later.** Like Claude Code, Codex does not keep
  telemetry it failed to send; the re-read of its session files restores the tokens, agent time,
  and repository of such a session.

## Where sessions go

Spantail decides each session's workspace and project on the server, from what the session
reports:

1. **A destination named for the session** — for example, a link file in the repository — wins.
2. **Otherwise the repository decides.** A repository a workspace admin has
   [mapped to a project](/admin/github-integration/) sends its sessions to that project,
   for everyone on the team and in every clone or worktree, as long as the remote URL matches.
3. **Only into your own workspaces.** A session is never placed in a workspace you are not a
   member of, or in an archived workspace, whatever the mapping says.

A session that none of these places arrives **unclassified**. The decision is made when the
session starts, and again once if its repository is reported only later. A session you have
assigned yourself is never moved. A change to the mapping applies to sessions that start
afterwards; it does not move earlier ones. If a workspace is archived, its sessions stay as they were and further activity for them is not recorded.

### Unclassified sessions

A session is unclassified when its repository is not mapped, when it is mapped to a workspace
you are not a member of, when a named destination is one you cannot use, or when it ran outside
any repository. Unclassified sessions are kept, not rejected:

- **Only you can see them** — not workspace admins, not instance admins.
- **They count nowhere.** No workspace's totals or reports include them.
- **They stay until you assign them** a workspace (and, optionally, a project). From then on the
  session is that workspace's activity.

## Read agent sessions

Choose **Agent sessions** in the workspace sidebar to list the workspace's sessions you can see,
most recently active first. Narrow the list by project, agent, and period. You see every session
in the projects you belong to and your own; workspace admins see every session in the workspace.
Unclassified sessions are not listed here.

Above the list, the period's totals show the number of sessions, their agent time, and their
tokens. A total adds up only the sessions whose value is known and says how many were unknown; if
no session's value is known, it reads **Unknown**.

Click a session — or select it with <kbd>J</kbd> / <kbd>K</kbd> and press <kbd>O</kbd> — to open
it in a panel docked at the right edge:

- **The agent and the title.** The title is one line the agent gave the session; a session
  without one reads *Untitled session*. Its title is visible only to whoever can see the session.
- **When it ran**: its date, start and end times, and the elapsed time between them.
- **Agent time**: the time the agent spent generating responses and running tools, not the time
  it waited for you. It is usually shorter than the elapsed time.
- **Tokens** per model, split into input, output, cache read, and cache write.
- **References**: the repository, branches, and pull requests or issues the session reported.
- **The session ID** the agent itself uses.

A value the agent has not reported reads **Unknown**, never 0. Move between sessions with
<kbd>↑</kbd> / <kbd>↓</kbd> and press <kbd>Esc</kbd> to close the panel.

## Configure OpenTelemetry by hand

Connecting writes these settings for you. To set them yourself — on a machine where you cannot
run the connecting client, for example — add them to the `env` of your Claude Code **user**
settings (`~/.claude/settings.json`); Claude Code ignores them in a repository's settings.

```json
{
  "env": {
    "CLAUDE_CODE_ENABLE_TELEMETRY": "1",
    "OTEL_LOGS_EXPORTER": "otlp",
    "OTEL_METRICS_EXPORTER": "otlp",
    "OTEL_EXPORTER_OTLP_PROTOCOL": "http/json",
    "OTEL_EXPORTER_OTLP_ENDPOINT": "https://<your-instance>/api/v2/otlp",
    "OTEL_EXPORTER_OTLP_HEADERS": "Authorization=Bearer <user ingest token>",
    "OTEL_METRICS_INCLUDE_REPOSITORY": "true"
  }
}
```

- The token is a **user ingest token**, obtained by connecting the machine (see
  [Connecting a machine](/api/connect/) in the API Reference to do it with `curl`). Written
  this way it sits in the settings file in plain text, so keep that file out of anything shared.
- Spantail accepts **logs and metrics**, in JSON (`http/json`) or protobuf (`http/protobuf`),
  optionally gzip-compressed. Traces are not accepted: leave `OTEL_TRACES_EXPORTER` unset.
- `OTEL_METRICS_INCLUDE_REPOSITORY` adds the repository URL, which Claude Code leaves out by
  default.

### Codex

For Codex, add an `[otel]` section to your Codex **user** configuration (`config.toml` in
`~/.codex`, or in `$CODEX_HOME` when set); Codex ignores it in a repository's configuration.
Codex takes the full logs address, including `/v1/logs`:

```toml
[otel]
exporter = { otlp-http = { endpoint = "https://<your-instance>/api/v2/otlp/v1/logs", protocol = "json", headers = { "authorization" = "Bearer <user ingest token>" } } }
```

Spantail accepts Codex's **logs** only; leave Codex's trace and metrics exporters pointed
elsewhere or off. As for Claude Code, a token written this way sits in the file in plain text.

### Send a copy from your own collector

If your organization already collects Claude Code's telemetry with an OpenTelemetry Collector,
add Spantail as a second destination there instead of changing each machine — for example with
an `otlphttp` exporter:

```yaml
exporters:
  otlphttp/spantail:
    endpoint: https://<your-instance>/api/v2/otlp
    headers:
      Authorization: Bearer ${env:SPANTAIL_INGEST_TOKEN}
service:
  pipelines:
    logs:
      exporters: [otlphttp/spantail] # alongside your existing exporters
    metrics:
      exporters: [otlphttp/spantail]
```

Forward metrics as Claude Code exports them, with **delta** temporality: agent time in metrics
converted to cumulative is ignored.

The token, not anything in the telemetry, decides whose sessions they are. Send one person's
activity with that person's token: a collector that serves several people needs a separate
route to Spantail for each of them.

## Stop sending from one repository

To keep one repository's Claude Code sessions out of Spantail, turn its exporters off in the
repository's `.claude/settings.local.json`, which git does not track:

```json
{
  "env": {
    "OTEL_LOGS_EXPORTER": "none",
    "OTEL_METRICS_EXPORTER": "none",
    "OTEL_TRACES_EXPORTER": "none"
  }
}
```

Sessions in that repository then send nothing: the plugin's hooks and its transcript re-read
check the same setting and send nothing for that repository either. This does not work where
managed settings or environment variables set when Claude Code starts set the same variables —
they take precedence.

This is for Claude Code only: Codex ignores a repository's telemetry settings, so a Codex
session cannot be kept out of Spantail per repository.

## Register an agent

:::note
Registered agents and agent tokens need the instance's agents feature, which an administrator
enables. Connecting a machine (above) does not.
:::

Open **Settings → Agents** (under Account) and create an agent. Each agent has
a **type** (currently Claude Code), a name, and an optional token expiry —
nothing more. Which workspace and project a session lands in is decided per
repository at ingest time, not on the agent.

You can enable or disable an agent at any time.

![The Agents settings page: the agent list with type and
status.](../../../assets/capturing-agents/01-agents-settings.png)

## Get the agent token

Each agent has one **agent access token** — a write-only, **ingest-only**
credential. It can only send agent activity; it is **not** accepted for the
[CLI](/guides/tools/cli/), [MCP](/guides/tools/mcp/), or the rest of the API
(those use a [personal API token](/guides/account-preferences/) and act as you).
Copy the agent token when you register the agent and store it securely; it is
scoped to your workspace membership and is checked on every ingest.

## Send activity

Using the agent token, your agent posts its turns to the ingest endpoint
(`POST /api/v1/agent-events`), and Spantail rolls them up into sessions. For
Claude Code the easiest path is the dedicated **Claude Code plugin** — see
[Claude Plugin](/guides/tools/claude-plugin/) — which captures sessions
automatically. Other agents send activity programmatically through the
ingest API.

Captured sessions link to the work they relate to: open a work entry and its
detail panel shows an **agent activity** card with the linked sessions, token
split, and pull requests.

![A work entry's detail panel with its agent-activity card: the linked sessions,
token split, and pull requests.](../../../assets/capturing-agents/02-entry-activity.png)

## Review agent activity

Open an agent's activity page to see its sessions over a date range, with stats,
a per-project breakdown, and token usage. This is a read-only rollup — the raw
per-turn telemetry is not shown.

Click a session row — or select it with <kbd>J</kbd> / <kbd>K</kbd> and press
<kbd>O</kbd> — to open its details in a panel docked at the right edge: project,
date, and duration; a usage card with the event count, active time, and tokens,
the input/output split, and the per-bucket token breakdown; the repositories,
branches, and references the session touched; and the session id. Move through
sessions with <kbd>↑</kbd> / <kbd>↓</kbd> (or the panel's prev/next buttons)
without reopening, and press <kbd>Esc</kbd> to close.

![An agent activity page: stats, the session list, and token usage for the
selected range.](../../../assets/capturing-agents/03-activity.png)
