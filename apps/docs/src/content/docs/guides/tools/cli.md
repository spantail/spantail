---
title: CLI
description: Use Spantail from the terminal or a script.
---

After this page you can log work, look through your records, and create and send reports from the
terminal.

The `spantail` command is also what [records your agents' activity](/guides/capturing-agents/), so you may
already have it.

## Install and sign in

You need Node.js 24 or later.

```bash
npm install --global spantail
spantail signin
```

The sign-in page asks what the command may do as you. The steps are in
[Capturing agent activity](/guides/capturing-agents/#sign-in-on-a-machine). If you belong to several
workspaces, `signin` also asks which one to use by default.

| Command | Description |
|---|---|
| `spantail signin` | Sign this computer in. Options: `--server` (address), `--name` (its name in the device list), `--workspace` (default workspace), `--no-claude-code` and `--no-codex` (leave an agent out), `--replace-otel` (replace OpenTelemetry settings you made yourself). |
| `spantail status` | Show who you are signed in as, your workspaces, and whether each agent sends its activity. |
| `spantail signout` | Sign this computer out and undo what `signin` set up. |

## Examples

```bash
spantail log "Fixed the build" --project website --duration 1h30m --tag ci
spantail log "Reviewed the fix" --project website --duration 45m --github acme/website#316
spantail entries list --from 2026-06-01 --to 2026-06-30
spantail report create --template <template-id> --range last-week
spantail report send <report-id> --to teammate@example.com --message "FYI"
```

Write a duration as `90`, `90m`, `2h`, or `1h30m`. Commands use your default workspace unless you add
`--workspace <slug>`. Commands that delete ask first; add `--yes` in a script.

## Commands

`spantail <command> --help` shows every option.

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

### Bulk import (JSONL)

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

## Environment variables

| Variable | Meaning |
|---|---|
| `SPANTAIL_API_URL` | The address `signin` offers when you give none. |
| `SPANTAIL_CONFIG_DIR` | Where to keep the sign-in, instead of `~/.config/spantail`. |
| `SPANTAIL_WORKSPACE_ID`, `SPANTAIL_PROJECT_ID` | Where to send the sessions of an agent started with them. They win over the repository's [link file](/guides/tools/claude-plugin/#choose-where-a-repositorys-sessions-go). |
| `SPANTAIL_BOT_NAME` | The name of the [bot](/self-hosting/agent-telemetry/#bots) that starts an agent. |

A script on a machine where nobody signs in uses the [REST API](/api/authentication/#oauth-apps) instead.

## If it warns about an older server

The CLI is updated separately from your Spantail. When your Spantail is older than the CLI expects, it
prints a warning. Most commands still work.
