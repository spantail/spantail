---
title: CLI
description: The spantail command-line client.
---

`spantail` is the command-line client. It signs a machine in so the Claude Code
and Codex sessions you run there are [captured](/guides/capturing-agents/), and
it talks to the REST API of a running Spantail instance, so it does the same
things the web app does — log and manage work entries, create and send reports,
share them, discuss them, and read your inbox — from your terminal or scripts.
Administration (users, workspaces, projects, templates) stays in the web app.

## Install

```bash
npm install -g spantail
```

Requires Node.js 24 or later. To run it once without installing, use
`npx spantail` in place of `spantail` — except for `spantail signin`: your
agents run the installed `spantail` command, so install it first.

The CLI is versioned and released independently of the Spantail server, so its
version number has nothing to do with your instance's. The two meet only at the
REST API, which grows by addition — a newer server always works with an older
CLI. The reverse can fall short, so the CLI prints a warning when it is pointed
at a server older than the oldest one it is tested against. It is only a
warning: most commands still work.

## Sign in on a machine

Sign each machine in once. One sign-in both captures its agents and lets
every other command act as you:

```bash
spantail signin
# Server URL: https://spantail.example.com
# To sign in, open this page in a browser and approve the code BCDF-GHJK: …
```

Open the page, check that it shows the same code, choose what the CLI may do
(**Read**, **Write**, and, only if you tick it, **Administer**) and its
**Access** (all your workspaces, or only selected workspaces and projects), and
approve. The machine
becomes one of your **signed-in devices**, and the CLI receives its two
credentials:

- the write-only **ingest token**, which the agents send their activity with.
  The CLI writes the OpenTelemetry settings into Claude Code's and Codex's
  user settings, which ask the CLI for the authorization header
  (`spantail otel-headers`), so the token is never written there.
- an **API token**, which the other commands and `spantail mcp` use to act
  as you, with the permissions and access you approved. It stays with the CLI:
  it is never written into the agents' settings, returned by the header
  helper, or sent by the hooks. It cannot manage your signed-in devices.
  Change its access later under **Settings → Signed-in devices**
  (**Configure**).

If you belong to several workspaces, `signin` also asks which one commands
use by default (`--workspace` names it). For Codex it also adds hooks to `hooks.json`; run `/hooks`
in Codex once and trust them. Restart running agent sessions afterwards. See
[Capturing agent activity](/guides/capturing-agents/#sign-in-on-a-machine) for
what is written and what happens when OpenTelemetry is already configured.

| Command | Description |
|---|---|
| `spantail signin` | Sign this machine in and set up its agents (`--server`, `--name` for the device list, `--workspace` for the default workspace, `--replace-otel`, `--no-claude-code`, `--no-codex`). Signing in again replaces the machine's earlier sign-in, both credentials included. |
| `spantail status` | Show the machine's sign-in, your workspaces and default workspace, and whether each agent sends to Spantail. |
| `spantail signout` | Revoke the machine's sign-in (both credentials) and remove what `signin` wrote. |
| `spantail hook <claude-code\|codex>` | Run by the agents' hooks: send a session's facts. You do not run it yourself. |

Both credentials and the default workspace are saved in one file,
`~/.config/spantail/signin.json`, readable only by you (mode `0600`). The
machine is listed once under **Settings → Signed-in devices**; revoking it
there, or `spantail signout`, stops both credentials at once.

## Common commands

```bash
spantail log "Fixed the build" --project website --duration 1h30m --tag ci
spantail log "Reviewed the fix" --project website --duration 45m --github acme/website#316 --github acme/website#352
spantail entries list --from 2026-06-01 --to 2026-06-30
spantail report create --template <template-id> --range last-week
spantail report view <report-id> > weekly.md
spantail report send <report-id> --to teammate@example.com --message "FYI"
```

### Lookup

| Command | Description |
|---|---|
| `spantail workspaces list` | List the workspaces you belong to. |
| `spantail projects list` | List the projects in a workspace. |
| `spantail search <query>` | Search your work entries and reports. |
| `spantail mcp` | Run a stdio [MCP](/guides/tools/mcp/) server for AI clients. |

### Work entries

| Command | Description |
|---|---|
| `spantail log <description>` | Log a work entry (`--project`, `--duration`, `--date`, `--note`, `--tag`, `--github`, `--session`). Repeat `--github` to attach several GitHub issues and pull requests, each as `owner/repo#123` or its URL, and `--session` to link several agent sessions by id. |
| `spantail entries list` | List recent work entries (`--project`, `--from`, `--to`, `--limit`). |
| `spantail entries view <id>` | Print one work entry in full, with its GitHub issues and pull requests and the ids of its linked sessions. |
| `spantail entries edit <id>` | Update fields of one of your entries; only the passed flags change. `--github` and `--session` replace the entry's issues and pull requests and its linked sessions (repeat for several); `--clear-github` and `--clear-sessions` remove them. |
| `spantail entries delete <id>` | Delete one of your entries (asks unless `--yes`). |
| `spantail entries stats` | Time logged and entry counts, grouped by up to four keys (`--group-by date,project,user,tag`; none: one total). Tag groups overlap. |
| `spantail entries tags` | List the distinct tags in scope, one per line. |
| `spantail entries import <file.jsonl>` | Bulk-import work entries from a JSONL file (`--workspace`, `--project`, `--user`, `--dry-run`). |

### Agent activity

| Command | Description |
|---|---|
| `spantail sessions list` | List agent sessions, most recently active first: a workspace's that you can read, or your own in Other (`--other`). Narrow by `--project`, `--agent`, `--product`, `--bot`, `--from`, `--to`; page with `--limit` and `--offset`. The ID column is what `--session` takes. A quantity the agent did not report shows as `unknown`, never 0. |
| `spantail sessions summary` | Summarize agent sessions grouped by up to four keys (`--group-by agent,date`; keys: `agent`, `product`, `date`, `workspace`, `project`, `user`, `bot`), with the same filters as `sessions list`, or `--mine` for all your own. One row per group and agent: sessions, agent time, input/output tokens, and how many sessions left agent time or tokens unknown. Tokens are never added up across agents. |
| `spantail agents list` | List your agents, with the name built from the account or the one you gave it. The ID column is what `--agent` takes. |

#### Bulk import (JSONL)

`spantail entries import` migrates work entries from another system. The file
holds one JSON object per line:

```json
{"project":"website","entryDate":"2024-07-15","durationMinutes":90,"description":"Reviewed onboarding flow","tags":["review"]}
```

Fields per line: `entryDate` (required — dates are taken verbatim, no timezone
conversion), `durationMinutes`, `description`, and optional `project` (slug;
lines without one use `--project`), `user` (author email; lines without one use
`--user`), `note`, `tags`, `startedAt`, `endedAt`, `externalId`.

By default every entry is authored by you. A `user` field (or `--user`)
attributes an entry to another account by email — the way to import a whole
team's history in one pass — but only an **instance admin** may name an author
other than themselves, and the email must belong to a member of the target
workspace. Non-admins can only import their own entries.

The whole file is validated first — any bad line fails the run with its line
number before anything is sent. Entries are then posted in atomic batches of
100 (each request fully succeeds or fully fails). Use `--dry-run` to validate
and resolve project slugs and author emails without importing.

`externalId` is normally omitted. Set it to keep the source system's id: it
becomes the entry's id (unique across the instance; charset `A-Za-z0-9._:-`;
prefix weak ids, e.g. `legacy-123`), and re-importing the same file then
updates those entries instead of duplicating them. Lines without an
`externalId` duplicate when imported again.

### Reports

| Command | Description |
|---|---|
| `spantail report templates` | List the report templates and their ids. |
| `spantail report create` | Create a report from a template and filters (`--template`, `--range` or `--from`/`--to`, `--project`, `--user`, `--tag`). |
| `spantail report preview` | Render a report without saving it. |
| `spantail report list` | List your saved reports with their ids, 50 at a time; page with `--limit` and `--offset`. |
| `spantail report view <id>` | Print a report's rendered Markdown to stdout (status to stderr). |
| `spantail report edit <id>` | Re-render with changed fields; omitted flags keep current values. |
| `spantail report delete <id>` | Delete a report (asks unless `--yes`). |

### Sending, sharing, and discussion

| Command | Description |
|---|---|
| `spantail report recipients <id>` | List a report's candidate recipients. |
| `spantail report send <id>` | Send a frozen snapshot to inboxes (`--to`, `--self`, `--message`). |
| `spantail report sends <id>` | Show the send history with read counts. |
| `spantail report share <id>` | Create a public share link (`--expires-in`, `--passcode`). |
| `spantail report shares <id>` | List a report's share links and their status. |
| `spantail report unshare <share-id>` | Revoke a share link. |
| `spantail report discussion <id>` | Show a thread's reactions and comments. `<id>` is a report id (current version) or, for a recipient, a mailbox message id (delivered version). |
| `spantail report comment <id> <body>` | Add a comment (`--edit`/`--delete` for your own). |
| `spantail report react <id> <emoji>` | Toggle a reaction on the current version or a comment (`--comment`). |

### Inbox

| Command | Description |
|---|---|
| `spantail inbox list` | List a mailbox folder (`--folder inbox\|starred\|sent\|archive\|trash`), 50 at a time; page with `--limit` and `--offset`. |
| `spantail inbox view <id>` | Print a received report snapshot (doesn't mark it read). |
| `spantail inbox counts` | Per-folder counts, including unread. |
| `spantail inbox read <id>` / `unread <id>` / `read-all` | Manage read state. |
| `spantail inbox flag <id>` | Star/archive/trash an item (`--sent` for sent batches). |

Run `spantail <command> --help` for the full options. Durations accept minutes
or hours/minutes forms: `90`, `90m`, `2h`, `1h30m`. Destructive commands ask
for confirmation; pass `--yes` in scripts.

## Configuration

Commands that need a workspace use `--workspace <slug>`, falling back to the
default chosen at sign-in.

| Variable | Meaning |
|---|---|
| `SPANTAIL_API_URL` | The server `signin` offers when none is given. The commands always use the machine's sign-in; there is no token variable. |
| `SPANTAIL_CONFIG_DIR` | Alternative directory for `signin.json`. |
| `SPANTAIL_WORKSPACE_ID`, `SPANTAIL_PROJECT_ID` | Read by the hooks: the workspace and project to send a session to, ahead of the repository's link file. |
| `SPANTAIL_BOT_NAME` | Read by the hooks: the name of the bot running the agent, sent with each report of the session. Unset or empty for a session you run yourself. |

A script that runs where nobody signs in calls the REST API with an
[OAuth app](/api/authentication/#oauth-apps) instead of the CLI.

## Use with AI clients

`spantail mcp` serves the Spantail tools over stdio, as the user the machine
is signed in as. The [Claude Code plugin](/guides/tools/claude-plugin/) uses
it for its skills and agents. See [MCP](/guides/tools/mcp/).
