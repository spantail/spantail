---
title: Claude Plugin
description: Complete each captured Claude Code session and work with Spantail from Claude Code.
---

The **Spantail plugin for Claude Code** adds hooks that complete each Claude Code session
Spantail captures, and skills and agents for logging work and building reports from inside
Claude Code.

Capturing starts with the [CLI](/guides/tools/cli/), not with the plugin: sign each machine in
once with `spantail signin` (see [Capturing agent activity](/guides/capturing-agents/)). Claude
Code then sends its activity over OpenTelemetry. The plugin's hooks add what OpenTelemetry does
not carry.

## Install

First install the CLI and sign the machine in:

```bash
npm install --global spantail
spantail signin
```

Then install the plugin in Claude Code:

```
/plugin marketplace add spantail/spantail
/plugin install spantail@spantail
```

Enabling the plugin asks for your instance URL and an optional **personal API token** for the
skills' MCP server (see [Skills and agents](#skills-and-agents)). Pick **user scope** when the
installer asks: one install covers every repository. The hooks do not use these settings — they
use the machine's sign-in.

## What the hooks add

When a turn ends (in the background) and when a session ends, the hooks run the CLI
(`spantail hook claude-code`). It re-reads the session's local transcript and sends:

- **The title**: the session's name, or the title of its plan (see
  [Session titles](/guides/capturing-agents/#session-titles)).
- **The branch** the session worked on, and **the pull requests** it touched.
- **The end**, when the session closes.
- **The account** the session ran on, which tells which of your
  [agents](/guides/#the-vocabulary) ran it.
- **The model calls** in the transcript, which complete a session whose OpenTelemetry export was
  lost while Spantail was unreachable. A call that arrived both ways is counted once.
- **The bot name**, when a bot runs Claude Code with `SPANTAIL_BOT_NAME` set.

Prompts, responses, tool input and output, and source code are never sent. The hooks never
delay a turn or fail a session: on a machine without the CLI, or one that is not signed in, they
do nothing — `/spantail:doctor` tells you why.

## Choose where a repository's sessions go

Spantail places each session from its repository: a repository your workspace admin
[mapped to a project](/admin/github-integration/) sends its sessions there, for everyone. To name
the workspace and project for a repository yourself, run in it:

```
/spantail:link
```

It asks for the workspace and project ids (copy them with the copy buttons in the sidebar:
workspace switcher and project list) and writes them to `.spantail/config.local.json` —
personal; keep it out of git (the skill reminds you if it is not ignored yet). For a team-shared
link, `/spantail:link --shared` writes `.spantail/config.json` instead; commit it once and every
collaborator inherits it. A personal file replaces the shared one entirely while it exists, and
the environment variables `SPANTAIL_WORKSPACE_ID` and `SPANTAIL_PROJECT_ID` win over both.

These files may carry only `workspaceId` and `projectId`: a cloned repository is untrusted, so
the hooks never take a server address or a token from it. A session is placed only in a
workspace you are a member of; otherwise it goes to
[Other](/guides/capturing-agents/#other).

## Keep a repository out

See [Stop sending from one repository](/guides/capturing-agents/#stop-sending-from-one-repository):
the setting that turns a repository's exporters off also stops the hooks.

## Skills and agents

| What | Purpose |
|---|---|
| `/spantail:log-work` | Log a work entry — from your words or from the current session's work. |
| `/spantail:log-work #N <duration> [date]` | Log against a GitHub issue: the server resolves the project from its repository mapping (see [GitHub integration](/admin/github-integration/)) and fills in the issue title and labels. |
| `/spantail:create-report` | Compose a report; always previews before saving, and can send it to teammates or your own inbox. |
| `/spantail:link [--shared]` | Name the workspace and project for the current repository (see [above](#choose-where-a-repositorys-sessions-go)). |
| `/spantail:doctor` | Check why sessions do not arrive, or land in the wrong place, and what to fix. |
| `spantail-work-analyst` (agent) | Retrospectives over your work entries. |
| `spantail-agent-activity-analyst` (agent) | Analysis of your agent activity. |

The skills and analysis agents act **as you**, so they use the
[Spantail MCP connection](/guides/tools/mcp/) with a personal API token. The plugin bundles this
MCP server: set the optional `apiToken` and it connects to your instance's `/mcp` over HTTP.
`/spantail:link` and `/spantail:doctor` work without it.

To use the MCP from another client, or without the plugin, register it manually — see
[MCP](/guides/tools/mcp/).

## Without the plugin

Signing in alone captures Claude Code's activity over OpenTelemetry. Without the plugin's hooks,
sessions have no title, branch, or pull requests, and what OpenTelemetry lost while Spantail was
unreachable is not filled in.
