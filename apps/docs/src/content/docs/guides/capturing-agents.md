---
title: Capturing agent activity
description: Sign in on your computer once, and know what is recorded and where it goes.
---

After this page, what Claude Code and Codex do on your computer is recorded in Spantail on its own, and
you know what is recorded and which project it lands in.

You sign in once on each computer. There is nothing to set up for each agent or each repository.

## Sign in on a machine

You need [Node.js](https://nodejs.org/) 24 or later and, for Codex, Codex 0.174.0 or later.

1. In a terminal, install the Spantail CLI and sign in:

   ```bash
   npm install --global spantail
   spantail signin
   ```

2. Enter the address of your Spantail. The terminal shows a short code and a page to open. If the
   computer has no browser, open the page on another device.
3. On the page, check that the device's name and the code match your terminal, and choose what the
   Spantail command may do as you:
   - **Read** and **Write** are ticked. Both are needed to log work from Claude Code or the terminal.
     **Administer** appears only for admins; leave it off unless you need it.
   - Under **Access**, keep **All workspaces and projects**, or limit the command to the ones you choose.
4. Choose **Allow**. Allow only a code you started yourself: it lets that computer act as you.
5. Restart Claude Code, Codex, and any editor that runs them. In Codex, run `/hooks` once and trust the
   Spantail hooks.

![The "Allow a device to sign in" page: the device's name and code, what it may do, and its
access.](../../../assets/capturing-agents/01-approve.png)

If you use Claude Code, also install the [Claude plugin](/guides/tools/claude-plugin/). It adds each
session's title, branch, and pull requests, and fills in what could not be sent while Spantail was
unreachable.

Work for a few minutes, then open [Agent activity](/guides/agent-activity/): your session is there. If
it is not, run `spantail status`, or `/spantail:doctor` in Claude Code, to see why.

:::note[If OpenTelemetry is already set up]
Signing in stops without changing anything when your organization already collects these agents'
telemetry. Ask your administrator to
[send a copy to Spantail](/self-hosting/agent-telemetry/#send-a-copy-from-your-own-collector) instead.
:::

## What is recorded

| | Claude Code | Codex |
|---|---|---|
| Start and end | Yes | Yes |
| Tokens, per model | Yes | Yes |
| Agent time | Yes, without the time it waited for you | Yes, including the time it waited for your approval |
| Repository | Yes | Yes |
| Branch | With the plugin | Yes |
| Title | With the plugin | If the conversation has a name |
| Pull requests | With the plugin | No |

**Your conversation is not recorded.** Prompts, answers, code, commands, and their output never stay in
Spantail.

### Session titles

A title is one line: the session's name, or the title of its plan. Everyone who can see the session can
read it. To stop recording titles, turn off **Record session titles** under **Settings → Agents**.
Titles already recorded stay.

## Where sessions go

Spantail places each session when it starts:

1. If the repository has a **link file**, the session goes to the workspace and project named there. You
   can create one yourself with
   [`/spantail:link`](/guides/tools/claude-plugin/#choose-where-a-repositorys-sessions-go).
2. Otherwise, if an admin has [linked the repository](/admin/github-repositories/) to a project, the
   session goes to that project.
3. Otherwise it goes to **Other**, which only you can see.

A session is never placed in a workspace you are not a member of. It goes to **Other** instead. Nothing
there needs fixing; to move a session out, see
[Sort activity in Other](/guides/agent-activity/#sort-activity-in-other).

## Stop recording

### On one computer

Run `spantail signout`. The computer stops sending, and its settings are put back. What it already sent
stays.

If the computer is lost, or you cannot use it, choose **Revoke** under
[Settings → Devices & apps](/guides/account-preferences/#devices--apps). It stops at once.

### Stop sending from one repository

For Claude Code, add this to `.claude/settings.local.json` in the repository:

```json
{
  "env": {
    "OTEL_LOGS_EXPORTER": "none",
    "OTEL_METRICS_EXPORTER": "none",
    "OTEL_TRACES_EXPORTER": "none"
  }
}
```

Codex cannot be turned off for one repository.

## Where signing in does not work

- **CI, servers, and bots** — an engineer can send their activity with a token. See
  [Sending from CI, bots, and collectors](/self-hosting/agent-telemetry/).
- **Claude Code on the web** — it does not send its activity to Spantail.
