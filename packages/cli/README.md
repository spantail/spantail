# spantail

Command-line client for [Spantail](https://github.com/spantail/spantail), the
open-source work observability platform. It signs a device in so its Claude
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

## Sign in

Sign each device in once:

```bash
spantail signin
```

It shows a code, and you allow the sign-in in the browser. That makes the device one
of your signed-in devices and gives the CLI its two credentials: a write-only
ingest token the agents send their activity with, and an API token every
other command and `spantail mcp` use to act as you, with the permissions you
choose when you allow the sign-in (it can never manage devices). Both, with
your default workspace, are kept in `~/.config/spantail/signin.json` (mode
0600). `spantail status` shows the sign-in; `spantail signout` revokes both
credentials and removes what `signin` wrote.

It then writes the OpenTelemetry settings and the hooks into Claude Code's
`~/.claude/settings.json` and Codex's `config.toml` and `hooks.json` (trust the
hooks with `/hooks` in Codex — Codex 0.174.0 or later — and again when a new
sign-in adds one), keeping your own hooks. The agents ask this CLI for the
authorization header (`spantail otel-headers`), so the token is never written
into their settings. The API token never goes to the agents, their settings,
or the hooks.

The hooks run `spantail hook <claude-code|codex>`, which re-reads the session's
local record and sends its title, branch, repository, account, end, and model
calls in the background. It sends only the calls not sent yet, and all of them
again when a session ends or is resumed. A Codex session's subagents are sent as
part of it. It never fails the agent and does
nothing on a device that is not signed in. `spantail status` shows whether the
hooks are set up and whether their last send succeeded.

## Quick start (work logging)

Once the device is signed in, log work and look at it:

```bash
spantail log "Fixed the build" --project website --duration 1h30m --tag ci
spantail log "Reviewed the fix" --project website --duration 45m --github acme/website#316 --github acme/website#352
spantail entries list
spantail report create --template weekly --range last-week   # prints the new report's id
spantail report view <report-id> > weekly.md
```

## Commands

| Command | Description |
|---|---|
| `spantail signin` | Sign this device in and set up its agents (`--server`, `--name`, `--workspace`, `--replace-otel`, `--no-claude-code`, `--no-codex`) |
| `spantail status` | Show the device's sign-in, your workspaces, and each agent's settings, hooks, and last send |
| `spantail signout` | Revoke the device's sign-in and remove what `signin` wrote |
| `spantail workspaces list` | List the workspaces you belong to |
| `spantail projects list` | List the projects in a workspace |
| `spantail log <description>` | Log a work entry (`--project`, `--duration`, `--date`, `--note`, `--tag`, `--github` — repeatable, `owner/repo#123` or a URL) |
| `spantail entries list` | List recent work entries (`--project`, `--from`, `--to`, `--limit`) |
| `spantail entries <view\|edit\|delete\|stats\|tags\|import>` | Inspect, change, or bulk-import work entries |
| `spantail sessions <list\|summary>` | List or summarize agent sessions |
| `spantail sessions calls <id>` | List the model calls of one agent session (`--limit`, `--offset`) |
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

`spantail signin` writes `$XDG_CONFIG_HOME/spantail/signin.json` (default
`~/.config/spantail/signin.json`) with mode 0600. The file stores both
credentials in plaintext — the same trust level as `~/.npmrc`. Beside it,
`hook-state/` holds how far the hooks have sent each session: ids, counts, and
times, no content or credentials.

| Variable | Meaning |
|---|---|
| `SPANTAIL_API_URL` | The server `signin` uses when none is given; the commands always use the device's sign-in |
| `SPANTAIL_CONFIG_DIR` | Alternative directory for `signin.json` and `hook-state/` |
| `SPANTAIL_BOT_NAME` | Read by the hooks: the bot running the agent, sent with each report of its session |

Commands that need a workspace use `--workspace <slug>`, falling back to the
default chosen at sign-in.

## MCP

`spantail mcp` serves the Spantail tools (log work, list entries, run reports, …)
over stdio, as the user the device is signed in as. The Claude Code plugin
uses it for its skills and agents; to add it to another client:

```bash
claude mcp add spantail -- spantail mcp
```

Spantail instances also expose a remote MCP endpoint at `<instance>/mcp` if you
prefer a direct HTTP connection.

## License

MIT
