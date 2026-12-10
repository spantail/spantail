# Spantail plugin for Claude Code

A [Claude Code](https://code.claude.com) plugin for [Spantail](https://spantail.com): hooks that
complete the sessions Spantail captures from Claude Code, and skills and agents for logging work
and building reports.

Capturing agent activity starts with the **Spantail CLI**, not with the plugin. Sign each machine
in once:

```bash
npm install --global spantail
spantail signin
```

`spantail signin` shows a code to approve in the browser. The approval signs the machine in as
one **signed-in device** that holds two credentials, kept by the CLI:

- a write-only **ingest token**: `spantail signin` writes Claude Code's (and Codex's)
  OpenTelemetry settings into your **user** settings, and Claude Code sends its activity with this
  token, getting the authorization header from the CLI each time (`otelHeadersHelper`), so the
  token is never written into a settings file;
- an **API token** the CLI uses for everything else, including `spantail mcp`, the MCP server the
  plugin's skills and agents use. It never goes to the agents, their settings, or the hooks.

Revoking the machine under **Settings → Signed-in devices** (or `spantail signout`) stops both. See
[Capturing agent activity](https://docs.spantail.com/guides/capturing-agents/).

## What the plugin adds

- **Hooks.** OpenTelemetry does not carry everything, and Claude Code does not keep what it failed
  to send. On `Stop` (in the background) and `SessionEnd`, the hooks run
  `spantail hook claude-code`, which re-reads the session's local transcript and sends what
  OpenTelemetry lacks — the title, the branch, the pull requests, the end, the account the session
  ran on, and the model calls, which fill in a session whose export was lost (a call that arrived
  both ways is counted once). Conversation text, tool input and output, and source code are never
  read into what is sent. The hooks return at once and never fail a turn: on a machine without
  the CLI, or that is not signed in, they do nothing.
- **Skills** (through the bundled Spantail MCP server, `spantail mcp`, which acts as you with the
  machine's sign-in):
  - `/spantail:log-work` — log a work entry, or capture the current session's work. The `#N` form
    (`/spantail:log-work #123 2h yesterday`) logs against a GitHub issue.
  - `/spantail:create-report` — compose a report; previews before saving, and can send it.
- **Skills without MCP:**
  - `/spantail:link` — name the workspace and project this repository's sessions go to.
  - `/spantail:doctor` — check why sessions are not arriving, or land in the wrong place.
- **Agents:** `spantail-work-analyst` (work-entry retrospectives) and
  `spantail-agent-activity-analyst` (agent activity analysis).

## Install

```
/plugin marketplace add spantail/spantail
/plugin install spantail@spantail
```

The plugin has no settings. Its hooks and its MCP server both need the Spantail CLI on your `PATH`
and a signed-in machine (`spantail signin`), and use that sign-in.

## Where sessions go

Spantail decides each session's workspace and project on the server: a repository mapped to a
project sends its sessions there, for the whole team. To name a destination yourself, the hooks
read, in this order:

1. `SPANTAIL_WORKSPACE_ID` and `SPANTAIL_PROJECT_ID` in the environment Claude Code runs in.
2. `.spantail/config.local.json` at the repository root — personal and gitignored; written by
   `/spantail:link`. While it exists it replaces the shared file entirely.
3. `.spantail/config.json` — committed and shared; written by `/spantail:link --shared`.

```json
{ "workspaceId": "<id>", "projectId": "<id>" }
```

A cloned repository is untrusted input, so only these two ids are read from its files — never a
server address or a token — and the server still places a session only in a workspace you are a
member of (otherwise it goes to Other). See [`docs/security.md`](../../docs/security.md).

## Keep a repository out

To send nothing from one repository, turn Claude Code's exporters off in its untracked
`.claude/settings.local.json`:

```json
{
  "env": {
    "OTEL_LOGS_EXPORTER": "none",
    "OTEL_METRICS_EXPORTER": "none",
    "OTEL_TRACES_EXPORTER": "none"
  }
}
```

The hooks and the re-read check the same setting and send nothing for that repository either.

## Files

| File | Purpose |
|---|---|
| `.mcp.json` | Registers the bundled MCP server (`spantail mcp`, stdio, the machine's sign-in) for the skills and agents. |
| `hooks/hooks.json` | Runs `spantail hook claude-code` on `Stop` and `SessionEnd`. |
| `skills/`, `agents/` | The skills and agents listed above. |

The hook logic and its tests live in the CLI (`packages/cli/src/commands/hook.ts`,
`packages/cli/src/hook/`).
