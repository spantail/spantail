# Spantail plugin for Claude Code

A [Claude Code](https://code.claude.com) plugin for [Spantail](https://spantail.com): skills and
agents for logging work and building reports, and for checking and setting where your sessions go.

The plugin is optional: the **Spantail CLI** alone captures your agent activity. Sign each device
in once:

```bash
npm install --global spantail
spantail signin
```

`spantail signin` shows a code, and you allow the sign-in in the browser. That signs the device in as
one **signed-in device** that holds two credentials, kept by the CLI:

- a write-only **ingest token**: `spantail signin` writes OpenTelemetry settings and hooks into
  Claude Code's (and Codex's) **user** settings, and Claude Code sends its activity with this
  token, getting the authorization header from the CLI each time (`otelHeadersHelper`), so the
  token is never written into a settings file;
- an **API token** the CLI uses for everything else, including `spantail mcp`, the MCP server the
  plugin's skills and agents use. It never goes to the agents, their settings, or the hooks.

Revoking the device under **Settings → Devices & apps** (or `spantail signout`) stops both. See
[Capturing agent activity](https://docs.spantail.com/guides/capturing-agents/).

## What the plugin adds

- **Skills** (through the bundled Spantail MCP server, `spantail mcp`, which acts as you with the
  device's sign-in):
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

The plugin has no settings. Its MCP server needs the Spantail CLI on your `PATH` and a signed-in
device (`spantail signin`), and uses that sign-in.

Earlier versions of the plugin carried the hooks that complete each session (its title, branch,
pull requests, and the model calls OpenTelemetry lost). `spantail signin` sets them up now: after
updating the plugin, update the CLI and sign in again on each device.

## Where sessions go

Spantail decides each session's workspace and project on the server: a repository linked to a
project sends its sessions there, for the whole team. To name a destination yourself, the hooks
`spantail signin` sets up read, in this order:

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
| `.mcp.json` | Registers the bundled MCP server (`spantail mcp`, stdio, the device's sign-in) for the skills and agents. |
| `skills/`, `agents/` | The skills and agents listed above. |
