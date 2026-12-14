---
title: Capturing agent activity
description: Sign in on each machine and capture the activity of your AI agents.
---

Spantail can capture what your AI agents do — coding sessions, tool calls, token
usage — as **agent activity**, and surface it next to your work. Activity is captured per
**session**: each session carries its own time and token usage, and belongs to one of your
[agents](/guides/#the-vocabulary).

## Sign in on a machine

To capture the agents on a machine, **sign in** to Spantail on that machine once. Signing in
gives the machine its own write-only **ingest token**. Every agent on the machine — Claude Code
and Codex — then sends its activity as yours with that token; there is no per-agent setup. A
machine you have not signed in on sends nothing, and Spantail's tools tell you so.

The same sign-in also gives the [CLI](/guides/tools/cli/) an **API token** of its own, so its
other commands, `spantail mcp`, and the [Claude Plugin](/guides/tools/claude-plugin/)'s skills
and agents work as you with no further step. That token stays with the CLI: it is never written
into the agents' settings or sent with their activity.

1. Install the [Spantail CLI](/guides/tools/cli/) and run `spantail signin` on the machine:

   ```bash
   npm install --global spantail
   spantail signin
   ```

   It shows a short code such as `BCDF-GHJK` and the address of the approval page
   (`https://<your-instance>/connect`). This also works on a remote or headless machine: open
   the address on any device with a browser.
2. Sign in if asked. The page shows the machine's name and the code.
3. Check that the code matches the one in your terminal, then choose **Approve**. The page lists
   what the machine gets: sending its agents' activity, and using Spantail as you from the CLI
   and its local MCP server. Approve only a code you started yourself — approving someone else's
   code lets their machine send activity, and read and write, as you.

The terminal then finishes signing in by itself. Signing in on the same machine again replaces
its earlier sign-in, both tokens included. `spantail status` shows whether the machine is signed in, as whom, and whether
each agent sends to Spantail.

### Where the settings go

Signing in writes the OpenTelemetry destination into each agent's **user** settings, for each
agent installed on the machine:

- **Claude Code**: `~/.claude/settings.json` — the OpenTelemetry variables in `env`, and
  `otelHeadersHelper`. The [Claude Plugin](/guides/tools/claude-plugin/) adds the hooks.
- **Codex**: `config.toml` (in `~/.codex`, or `$CODEX_HOME`) — an `otel.exporter` and
  `otel.headers_helper`, which needs **Codex 0.174.0 or later** — and the hooks in `hooks.json`
  next to it. Codex runs a new hook only after you trust it: run `/hooks` in Codex once and trust
  Spantail's hooks.

Leave an agent out with `--no-claude-code` or `--no-codex`.

- **The token stays out of those files.** By default the agent asks the Spantail CLI for the
  authorization header each time it needs one, so the token is never written into a settings
  file, which is often synced or published with dotfiles. Only where no CLI is available is the
  token written into the settings as a static header — keep such a file out of anything shared.
  In CI, use an [environment token](#where-you-cannot-sign-in) from a secret instead.
- **Settings apply to new sessions.** Restart running sessions, and restart long-running agent
  apps (a desktop app or an IDE extension), for them to start sending.
- **If OpenTelemetry is already configured,** signing in does not overwrite it. An agent sends
  each kind of telemetry to one destination, so when your organization already collects it —
  through managed settings or environment variables set at launch — signing in stops and points
  you to sending a copy to Spantail from your existing collector instead. A configuration that
  exists only in your own user settings is replaced only after you confirm it (or pass
  `--replace-otel`). Signing in checks this before it asks you to approve anything.

### Sign out

`spantail signout` signs the machine out: it revokes the machine's sign-in — both its tokens —
and removes what signing in wrote into the agents' settings, leaving the rest of those files as they were. What the machine
already sent is kept.

### Where you cannot sign in

A shared server is treated like your own machine: whoever signs in on it, the activity is theirs.
Activity not tied to a user is not captured.

An environment where nobody can sign in — CI, for example — is captured with an **environment
token**: an ingest token you issue yourself and place there. It is the same write-only kind as a
signed-in machine's: the activity it sends is yours, its [agent](/guides/#the-vocabulary) is
decided by the AI provider account the agent reports, and it goes where any other activity
would (see [Where sessions go](#where-sessions-go)).

1. Under **Settings → Signed-in devices**, choose **Add environment token**.
2. Give it a label that tells you where it is placed, such as `GitHub Actions: my-repo`, and
   choose when it expires: after 30, 90 (the default), or 365 days, or never. An expired token
   stops working, as if revoked.
3. Copy the token, which is shown only once, and store it as a secret in the environment.

[Capturing agent activity in CI](/guides/capturing-ci/) shows how to send Claude Code's activity
from GitHub Actions with it.

**Claude Code on the web is not captured.** A cloud environment can reach Spantail and hold an
environment token, but the Claude Code it runs does not send its telemetry to a Spantail you
configure, so its sessions do not appear. What they produce — pull requests and branches — still
shows through the [GitHub integration](/guides/tools/github-integration/).

### Signed-in devices

Your **signed-in devices** — the machines you have signed in on and the environment tokens you
have issued, marked **Environment** — are listed under **Settings → Signed-in devices** with their
expiry, so you can revoke them. Choose **Revoke** to stop a device at once — for a signed-in
machine, both its ingest token and the CLI's API token; a device's name is only a label. If a machine is lost or stolen, or an environment token may have leaked, revoke it
right away. What a device sent — revoked, expired, or not — can be found and deleted, in every
workspace and in Other, with **Delete sessions**, and only you can delete it.

## What is captured from Claude Code

Claude Code sends its activity over OpenTelemetry. From it, Spantail records each **session** —
one Claude Code session, with the subagents it started counted in — with:

- **Tokens** per model and kind: input, output, cache read, and cache write.
- **Agent time**: the time Claude Code spent running tools and generating responses. Time you
  spend typing, and time waiting for you to approve a tool, is not counted.
- **Start and end**: the first and last activity Spantail received. Claude Code does not report
  a session's end, so a session ends at its last activity.
- **The repository**, as its remote URL reduced to host and path — any credentials, query, or
  fragment in it are dropped.
- **The AI provider account** Claude Code reports, which tells which of your
  [agents](/guides/#the-vocabulary) ran the session. It never decides whose session it is: that
  is always the user whose ingest token sent it. Activity whose account is not known goes to your
  **unknown agent** for the product.

OpenTelemetry does not carry everything, so the [Claude Plugin](/guides/tools/claude-plugin/)'s
hooks add:

- **The title**: the session's name, or the title of its plan — see [Session titles](#session-titles).
- **The branch** the session worked on.
- **The end**, when the session closes.
- **A bot name**, when the session was started by a bot that names itself (see [Bots](#bots)).

`/clear` starts a new Claude Code session, and so a new session in Spantail.

**Never stored:** prompts, responses, tool input and output, cost, your email address, and the
machine's host name — even when Claude Code is configured to export them, they are dropped when
they arrive.

### Session titles

A session's title is recorded **by default**: one line of up to 200 characters, taken as it is
from the name the session was given or its plan's title — Spantail infers nothing. A longer or
multi-line text is not recorded at all, rather than cut. The title is visible wherever the
session is: while a session is in **Other**, only you see it.

To stop recording titles, turn off **Record session titles** in **Settings → Preferences**.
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
**session** — one Codex conversation — with:

- **Tokens** per model and kind: input, output, cache read, and cache write. Codex counts cached
  tokens inside its input count; Spantail splits them out, so input means the tokens that were
  not cached, as for Claude Code.
- **Start and end**: the conversation's start and the last activity Spantail received.
- **The AI provider account** Codex reports, which tells which of your agents ran the session.
  As for Claude Code, the account never decides whose session it is, and activity whose account is
  not known goes to your unknown agent.

Codex's telemetry carries neither agent time nor anything about the repository, so the hooks
signing in sets up for Codex, and a re-read of Codex's own session files, add:

- **Agent time**: the sum of the durations of the session's completed turns, as Codex records
  them. A turn still running is counted once it completes.
- **The repository and branch** the session worked in, reported when the session starts and by
  the re-read. Until they arrive the session is in **Other**; once they do, its destination is
  decided again (see [Where sessions go](#where-sessions-go)).
- **The title**: the conversation's name in Codex, when it has one (see
  [Session titles](#session-titles)).
- **The end**, when the session closes.
- **A bot name**, when the session was started by a bot that names itself. For Claude Code and
  Codex alike, a bot names itself by setting `SPANTAIL_BOT_NAME` in the environment it runs the
  agent in; the hooks send the name with every report of the session. Unset or empty, no bot is
  claimed.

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
   [linked to a project](/admin/github-integration/) sends its sessions to that project,
   for everyone on the team and in every clone or worktree, as long as the remote URL matches.
3. **Only into your own workspaces.** A session is never placed in a workspace you are not a
   member of, or in an archived workspace, whatever the repository's link says.

A session that none of these places goes to **Other**. The decision is made when the
session starts, and again once if its repository is reported only later. A session you have
assigned yourself is never moved. A change to a repository's link applies to sessions that start
afterwards; it does not move earlier ones, except your own sessions in Other when you
[link the repository](#sort-a-session-in-other) yourself. If a workspace is archived, its sessions stay as they were and further activity for them is not recorded.

### Other

**Other** is agent activity that belongs to no workspace: its repository is not linked, it is
linked to a workspace you are not a member of, a named destination is one you cannot use, or it
ran outside any repository. It is ordinary activity, not a state to fix:

- **Only you can see it** — not workspace admins, not instance admins.
- **It counts in no workspace.** No workspace's totals or reports include it; the
  [Agent activity](#view-agent-activity) page shows it next to your workspaces.

To send a repository's future sessions to a workspace, name the destination in the repository
(a link file, rule 1 above), or have the repository linked to a project (rule 2) — from the
session itself, below, or in the [GitHub integration](/admin/github-integration/) settings.

### Sort a session in Other

Open a session in Other on the [Agent activity](#view-agent-activity) page. Its panel
offers two ways out:

- **Link this repository** links the session's repository to a project you pick. Your own past
  sessions of that repository in Other move there, and from then on everyone's sessions of it
  follow the link. Other people's past sessions in Other stay where they are, and sessions
  that named their own destination are not moved. Only an instance admin or an admin of the
  workspace can link a repository, and only one that is not linked yet; anyone else sees why
  instead of the button.
- **Assign only this session** moves just this session to a workspace you are a member of, with
  an optional project. Spantail does not move it again.

![A session in Other open in its panel, with Link this repository and Assign only this session at
the bottom.](../../../assets/agent-activity/04-other-panel.png)

## Bots

A **bot** — an agent that acts on its own, such as an Orca bot — is yours: its activity is part of
your agent activity, sent with your ingest token, and it belongs to no workspace. A bot is known by
the name it gives itself when it reports its session: the `botName` field of the
[session ingest API](/api/agent-session-ingest/), the endpoint the plugin's hooks also use.
Sessions it ran show the bot's name next to the agent, to everyone who can see them.

- **Where its activity goes** follows the same rules as any other session. A bot that runs outside
  any repository, or wants a particular place, names its destination in the same report
  (`workspaceId`, and optionally `projectId`); otherwise the repository decides, or the session
  goes to Other.
- **A bot's name arrives only with the hooks.** Activity that reaches Spantail only over
  OpenTelemetry — such as [CI](/guides/capturing-ci/) — cannot name a bot, and shows as yours
  without one.
- **To stop a bot**, revoke the token it sends with. Bots cannot be renamed; a bot that reports
  another name shows under that name.

## View agent activity

Agent activity appears next to your work: on Home, on the project pages, and in the detail panel
of any work entry it is linked to. Activity is shown per agent, and tokens are not added up across
agents. A value the agent has not reported reads **Unknown**, never 0.

Home shows your own activity in the current workspace — see
[Home & project pages](/guides/projects-timeline/#home). A project's page shows everyone's
activity in the project — see [Project pages](/guides/projects-timeline/#project-pages).

The **Agent activity** page — **Agent activity** in the header, next to **Reports** — shows your
own activity across workspaces for a period (the last 30 days unless you pick another). Only you
see it; nobody else's activity is on it.

- **Workspaces**: one card per workspace you were active in, with the projects you were active
  in, and one for **Other**.
- **Agents**: one card per agent you used, with the workspaces it was active in.
- **Bots**: one card per bot that ran sessions for you, with the workspaces it was active in.

An agent or bot card names the workspaces (and **Other**) with the most tokens first, and folds
the rest into a count.

![The Agent activity dashboard: the sidebar, and cards per workspace, agent, and
bot.](../../../assets/agent-activity/01-dashboard.png)

Each card shows one agent's input and output tokens for the period and their daily trend. A card
that more than one agent contributed to has a picker to switch between them. Tokens of activity
whose usage is unknown are left out.

The sidebar's heading carries a **Close** button that returns to your workspace's home, as in
Reports and Inbox. The sidebar lists the dashboard, each of your workspaces and **Other**, each of your agents, and
each bot active in the period. Each opens a page of its own, with its cards and a list of the
sessions behind them — title, project, time, agent, bot, branch or pull request, whether you
logged a work entry from it, and tokens.

A workspace's page starts with one card per project you were active in, most tokens first, and a
**No project** card when some sessions have no project; each opens the project's own page, also
listed under its workspace in the sidebar, with its agent and bot cards and its sessions. On a
workspace's page, the agent and bot cards name the projects they were active in instead of
workspaces (and **No project**); on a project's page and **Other**'s page they name none.

![A workspace's page: its project cards, its agent and bot cards naming the projects, and the
list of its sessions.](../../../assets/agent-activity/02-drill-down.png)

Open a session to see its details in a panel, and step to the previous or next one: its agent,
project and tokens, bot, repository, branch, agent time, when it ran, tokens per model (with
their total when it used several models), the work entries you logged from it, and the GitHub
issues and pull requests it references, by number. Open one of those work entries to see it in
the same panel; **Back to session** returns.

![A session's detail panel beside the list: its agent, tokens per model, the work entry logged
from it, and its GitHub pull request.](../../../assets/agent-activity/03-session-panel.png)

## Configure OpenTelemetry by hand

Signing in writes these settings for you. To set them yourself — on a machine where you cannot
run the sign-in client, for example — add them to the `env` of your Claude Code **user**
settings (`~/.claude/settings.json`); Claude Code ignores them in a repository's settings.

```json
{
  "env": {
    "CLAUDE_CODE_ENABLE_TELEMETRY": "1",
    "OTEL_LOGS_EXPORTER": "otlp",
    "OTEL_METRICS_EXPORTER": "otlp",
    "OTEL_EXPORTER_OTLP_PROTOCOL": "http/json",
    "OTEL_EXPORTER_OTLP_ENDPOINT": "https://<your-instance>/api/otlp",
    "OTEL_EXPORTER_OTLP_HEADERS": "Authorization=Bearer <ingest token>",
    "OTEL_METRICS_INCLUDE_REPOSITORY": "true"
  }
}
```

- The token is an **ingest token**, obtained by signing in on the machine (see
  [Signing in on a machine](/api/connect/) in the API Reference to do it with `curl`). Written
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
exporter = { otlp-http = { endpoint = "https://<your-instance>/api/otlp/v1/logs", protocol = "json", headers = { "authorization" = "Bearer <ingest token>" } } }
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
    endpoint: https://<your-instance>/api/otlp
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

## Upgrading from V1

V2 replaces registered agents and their agent access tokens with
[signing in on each machine](#sign-in-on-a-machine). When your instance is upgraded:

- **Your V1 sessions are carried over.** Each keeps its workspace, project, times, tokens, and
  references, and goes to your unknown agent for Claude Code. Its agent time reads **Unknown** — V1's active
  time included the time the agent waited for you — and it has no title.
- **Registered agents and agent access tokens are removed.** The V1 Claude Code plugin stops
  sending the moment the instance is upgraded; activity it would have sent is not recorded.
- **Work entries and reports are never lost.** Saved and sent reports keep the content they had
  when they were made.
- **Work entries keep their linked sessions.** A work entry's detail panel still lists its
  linked **agent activity**, each session with its input and output tokens.

![A work entry's detail panel listing its linked agent activity, each session with its
input and output tokens.](../../../assets/capturing-agents/02-entry-activity.png)

To keep capturing, on **every machine** that used an agent access token:

1. Update the [Claude Plugin](/guides/tools/claude-plugin/) to its V2 release.
2. Install the [Spantail CLI](/guides/tools/cli/) and
   [sign in on the machine](#sign-in-on-a-machine) with `spantail signin`.
