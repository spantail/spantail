---
title: Capturing agent activity
description: Set up agent tokens and capture the sessions your AI agents run.
---

Spantail can capture what your AI agents do — coding sessions, tool calls, token
usage — and surface it next to your work: on each agent's activity page, and in
the detail panel of any work entry the sessions are linked to. Activity is
captured per **session**: each session carries its own duration and token usage,
and sessions are grouped by agent.

:::note
Agent ingest must be enabled for the instance by an administrator. If you don't
see the Agents settings described below, ask your instance admin.
:::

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

## Register an agent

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
