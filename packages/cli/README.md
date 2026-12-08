# spantail

Command-line client for [Spantail](https://github.com/spantail/spantail), the
open-source work observability platform. It signs a machine in so its Claude
Code and Codex sessions are captured, and it talks to the REST API of
a running Spantail instance — self-hosted on Cloudflare Workers — so you need
one (or its URL) before the CLI is useful.

## Install

```bash
npm install -g spantail
```

Requires Node.js 24 or later. To run it once without installing, use
`npx spantail` in place of `spantail` — but install it before `spantail signin`:
the agents run the installed command.

## Capture your agents

Sign each machine in once:

```bash
spantail signin
```

It shows a code to approve in the browser, then writes the OpenTelemetry
settings into Claude Code's `~/.claude/settings.json` and Codex's
`config.toml` (plus Codex hooks in `hooks.json`; trust them once with `/hooks`
in Codex — Codex 0.174.0 or later). The agents ask this CLI for the
authorization header (`spantail otel-headers`), so the token is never written
into their settings. `spantail status` shows the sign-in; `spantail signout`
revokes it and removes what `signin` wrote. The token is kept in
`~/.config/spantail/signin.json` (mode 0600), apart from the API token below.

The hooks — the Claude Code plugin's, and the Codex hooks `signin` adds — run
`spantail hook <claude-code|codex>`, which re-reads the session's local record
and sends its title, branch, repository, account, end, and model calls in the
background. It never fails the agent and does nothing on a machine that is not
signed in.

## Quick start (work logging)

1. In the Spantail web UI, create an API token under **Account → API tokens**
   (open the user menu in the top-right corner; read and write scopes
   recommended).
2. Log in and pick a default workspace:

```bash
spantail auth login
# Server URL: https://spantail.example.com
# API token: (paste, input is hidden)
```

3. Log work and look at it:

```bash
spantail log "Fixed the build" --project website --duration 1h30m --tag ci
spantail log "Reviewed the fix" --project website --duration 45m --github acme/website#316 --github acme/website#352
spantail entries list
spantail report create --template default --range last-week   # prints the new report's id
spantail report view <report-id> > weekly.md
```

## Commands

| Command | Description |
|---|---|
| `spantail signin` | Sign this machine in and set up its agents (`--server`, `--name`, `--replace-otel`, `--no-claude-code`, `--no-codex`) |
| `spantail status` | Show the machine's sign-in and each agent's settings |
| `spantail signout` | Revoke the machine's sign-in and remove what `signin` wrote |
| `spantail auth login` | Validate and save credentials (`--server`, `--token` for non-interactive use) |
| `spantail auth status` | Show the active connection and signed-in user |
| `spantail auth logout` | Remove saved credentials (the token itself stays valid) |
| `spantail workspaces list` | List the workspaces you belong to |
| `spantail projects list` | List the projects in a workspace |
| `spantail log <description>` | Log a work entry (`--project`, `--duration`, `--date`, `--note`, `--tag`, `--github` — repeatable, `owner/repo#123` or a URL) |
| `spantail entries list` | List recent work entries (`--project`, `--from`, `--to`, `--limit`) |
| `spantail entries <view\|edit\|delete\|stats\|tags\|import>` | Inspect, change, or bulk-import work entries |
| `spantail report list` | List your saved reports with their ids |
| `spantail report view <id>` | Print a report's rendered markdown to stdout |
| `spantail report create` | Create a report from a template and filters (`--template`, `--range`, `--from`/`--to`, `--workspace`, ...) |
| `spantail report <preview\|edit\|delete\|templates>` | Render without saving, re-render, delete, list templates |
| `spantail report <send\|sends\|recipients\|share\|shares\|unshare>` | Send a report to inboxes, or manage its public share links |
| `spantail report <discussion\|comment\|react>` | Read and write a report's comments and reactions |
| `spantail inbox <list\|view\|counts\|read\|unread\|read-all\|flag>` | Work through your mailbox |
| `spantail search <query>` | Search your work entries and reports |
| `spantail mcp` | Run a stdio MCP server bridging AI clients to your instance |

Run `spantail <command> --help` for the full options. Durations accept minutes
or h/m forms: `90`, `90m`, `2h`, `1h30m`. Tables and rendered markdown go to
stdout; prompts, summaries, and errors go to stderr. Exit codes: `0` success,
`1` runtime error, `2` usage error.

## Configuration

`spantail auth login` writes `$XDG_CONFIG_HOME/spantail/config.json` (default
`~/.config/spantail/config.json`) with mode 0600. The file stores the API token
in plaintext — the same trust level as `~/.npmrc`. Prefer the interactive
prompt over `--token`, which lands in your shell history.

Environment variables override the config file per field:

| Variable | Meaning |
|---|---|
| `SPANTAIL_API_URL` | Instance base URL |
| `SPANTAIL_API_TOKEN` | API token |
| `SPANTAIL_CONFIG_DIR` | Alternative config directory |
| `SPANTAIL_BOT_NAME` | Read by the hooks: the bot running the agent, sent with each report of its session |

Commands that need a workspace use `--workspace <slug>`, falling back to the
default chosen at login.

## MCP

`spantail mcp` serves the Spantail tools (log work, list entries, run reports, …)
over stdio for AI clients that do not support remote MCP servers. It uses the
same credentials as the other commands, so after `spantail auth login`:

```bash
claude mcp add spantail -- spantail mcp
```

Spantail instances also expose a remote MCP endpoint at `<instance>/mcp` if you
prefer a direct HTTP connection.

## License

MIT
