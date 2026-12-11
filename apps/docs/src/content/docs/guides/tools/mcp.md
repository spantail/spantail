---
title: MCP
description: Remote /mcp and stdio MCP servers for AI clients.
---

Spantail speaks the **Model Context Protocol (MCP)**, so AI clients can log and
manage work entries, search, read agent activity, create, read, and send
reports, and work through your messages and their discussions against your
instance through their own tools. MCP is a client of the same REST API, so it
respects the same permissions as you: read tools need the `read` scope, and
tools that change anything need the `write` scope.

The tool set is deliberately smaller than the [CLI](/guides/tools/cli/): share
links stay human-initiated. An agent can deliver a report it created — to
teammates or to your own inbox — the same way **Send** works in the web app, and
triage the messages you receive: react to and comment on each report, then mark
it read or archive it.

## Two ways to connect

- **Remote endpoint** — your instance exposes `<instance>/mcp` over HTTP. Use
  this if your client supports remote MCP servers; you add it by its URL alone
  and approve it in the browser.
- **Stdio server** — run `spantail mcp` locally (from the [CLI](/guides/tools/cli/))
  on a machine you have [signed in on](/guides/tools/cli/#sign-in-on-a-machine).
  It acts as you with the API token the machine received when it signed in
  (with the permissions and access you chose when approving it); there is no token to paste.

## Authenticate

### Remote endpoint: approve the client in the browser

Add `<instance>/mcp` to your MCP client by its URL. The first time the client
connects, Spantail answers with the [MCP authorization](/api/authentication/#standards) challenge, and the client
opens your browser:

1. **Sign in** to Spantail, with whatever you normally sign in with.
2. **Allow access** on the consent screen. It names the client (and the host it
   identified itself from) and lists what it asks for — **Read**, **Write**,
   and **Administer** (the `read`, `write`, and `admin` scopes). Untick what
   you do not want to allow; **Administer** is never ticked unless you tick it.
   Under **Access**, keep **All** or choose **Only selected** to limit the client
   to some workspaces or projects (see [Access](/api/authentication/#access)).
3. The browser returns to the client, which now works as you, within the scopes
   and access you allowed and never beyond your own permissions.

Nobody copies a token. The client is listed as a **connected app** under
[Settings → Signed-in devices](/guides/account-preferences/#signed-in-devices),
with when it was last used and its access; **Configure** changes the access,
and **Revoke** stops it at once, and it has to ask for approval again.

The client receives its own credential: an access token that lasts an hour and,
when the client asks for it, a refresh token that keeps it signed in for up to
30 days. The token works only on `/mcp`, not on the REST API, and only while
your approval stands and your account is enabled.

The remote endpoint accepts nothing else. The tokens a machine receives when
you sign in on it are **not** accepted here: its ingest token can only send
agent activity (see [Capturing agent activity](/guides/capturing-agents/)), and
its device API token is for the machine's own stdio server. A client that
cannot sign in through the browser runs the stdio server on a signed-in machine
instead.

## Set up

### Claude

In Claude, add a custom connector with your instance's `/mcp` URL (for example
`https://spantail.example.com/mcp`) and connect it; Claude opens the browser
for you to sign in and allow access.

### Claude Code

Add the remote endpoint as an HTTP MCP server, then connect it from `/mcp` in
Claude Code to sign in and allow access in the browser:

```bash
claude mcp add --transport http spantail https://spantail.example.com/mcp
```

If you use the [Spantail plugin for Claude Code](/guides/tools/claude-plugin/),
it bundles the stdio server (`spantail mcp`) — sign the machine in and skip the
manual setup below.

On a signed-in machine, the stdio server registers in one line:

```bash
claude mcp add spantail -- spantail mcp
```

## Available tools

| Tool | What it does |
|---|---|
| `list_workspaces` | List your workspaces (call first to resolve ids). |
| `list_projects` | List the projects in a workspace. |
| `log_work` | Create a work entry, optionally with GitHub issues and pull requests and the agent sessions to link. |
| `log_work_github` | Log work against a GitHub issue or pull request by its number, from inside a repository: the server picks the project from the repository's link, fills the title and labels, and links matching sessions. Further issues and pull requests, and sessions to link, can be added. |
| `log_work_batch` | Create up to 100 work entries in one atomic request (all or none). Entries with an `externalId` upsert instead of duplicating. |
| `list_entries` | List work entries, with optional filters. |
| `get_work_entry_summary` | Work entries with the same filters as `list_entries`, grouped by up to four keys (`groupBy`: date, project, user, tag): the minutes logged and how many entries per group. Tag groups overlap, since an entry counts under each of its tags. |
| `update_entry` | Update one of your work entries. GitHub issues and pull requests, and linked agent sessions, are replaced when sent (`[]` removes them) and kept when omitted. |
| `delete_entry` | Delete one of your work entries. |
| `search` | Search your work entries and reports by text. |
| `list_report_templates` | List the instance's report templates. |
| `list_reports` | List your saved reports. |
| `get_report` | Fetch a report, including its rendered Markdown. |
| `preview_report` | Render a report from a template, scope, and period without saving it. |
| `create_report` | Create a report; adopts the template's suggested name when none is given. |
| `update_report` | Re-render an existing report with changed fields (new version). |
| `list_report_recipients` | List who a report can be sent to (members of its workspaces, minus you), to resolve names to user ids. |
| `send_report` | Send a report to teammates and/or your own inbox, with an optional message. Delivers the report's current version, which later updates don't change. Owner only; needs a token with the `write` scope. |
| `list_report_sends` | List a report's send history (recipients, message, how many opened it). |
| `list_messages` | List your messages in a folder (`inbox` by default, or `starred`, `sent`, `archive`, `trash`). |
| `get_message` | Open a message: its sender, the delivered report's Markdown, and the `reportContentId` its discussion is keyed by. Does not mark it read. |
| `set_message_read` | Mark a received message read or unread. |
| `set_message_flags` | Star, archive, or trash a message (or undo it). |
| `get_report_discussion` | Read a sent report's discussion: reactions on the body and the comments with their reactions. |
| `add_report_comment` | Comment on a sent report (participants only: its owner and that version's recipients). |
| `update_report_comment` | Edit a comment you wrote. |
| `delete_report_comment` | Delete a comment you wrote. |
| `add_report_reaction` | Add your reaction (e.g. `+1`) to a report's body or one of its comments. Adding one that is already there keeps it. |
| `remove_report_reaction` | Remove your reaction from a report's body or a comment. Removing one that is not there does nothing. |
| `list_agent_sessions` | List agent sessions — a workspace's that you can read, or your own in Other — narrowed by project, agent, product, bot, and dates. Unknown quantities are null, never 0. |
| `get_agent_session_summary` | Agent sessions with the same filters as `list_agent_sessions` (or `mine: true` for all your own), grouped by up to four keys (`groupBy`: agent, product, date, workspace, project, user, bot): session counts, agent time, how many left agent time or tokens unknown, and tokens per agent — never added up across agents. |
| `list_agents` | Your agents, with the name built from the account or the one you gave it. |

### Stdio-only tools

The stdio server (`spantail mcp`) additionally registers tools that read the
local filesystem — the remote `/mcp` endpoint runs on the server and never
offers them:

| Tool | What it does |
|---|---|
| `import_work_entries` | Bulk-import work entries from a local JSONL file (same format and semantics as [`spantail entries import`](/guides/tools/cli/)). |
