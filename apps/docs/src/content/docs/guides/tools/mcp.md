---
title: MCP
description: Use Spantail from Claude and other AI clients.
---

After this page you can ask Claude, or another AI client that supports MCP, to log your work, look
through your records, and create reports.

If you use Claude Code, the [Claude plugin](/guides/tools/claude-plugin/) already includes this, and you
can skip this page.

## Connect

Give your client the address of your Spantail followed by `/mcp`, for example
`https://spantail.example.com/mcp`. It opens your browser, where you
[allow it to act as you](/guides/account-preferences/#allow-an-app-to-act-as-you). There is no token to
copy.

**In Claude**, add a custom connector with that address, then connect it.

**In Claude Code**, without the plugin:

```bash
claude mcp add --transport http spantail https://spantail.example.com/mcp
```

Then run `/mcp` in Claude Code to connect it.

To limit or disconnect a client later, use
[Settings → Devices & apps](/guides/account-preferences/#devices--apps).

## What you can ask for

Your client shows the full list of tools. They cover:

| | What it can do |
|---|---|
| Work entries | Log work, one entry or many at once, or against a GitHub issue. List, sum up, edit, and delete your entries. |
| Agent activity | List and sum up sessions: how long agents worked, and the tokens of each. |
| Reports | Preview, create, and update reports, and send them to teammates or to your own inbox. |
| Messages | Read the reports sent to you, comment and react, and mark, star, archive, or trash them. |
| Search | Find your work entries and reports by text. |

It sees and changes only what you can, and only what you allowed. It cannot create share links; do that in
the [app](/guides/reports/#share-it-with-anyone-by-link) or with the
[CLI](/guides/tools/cli/#sending-sharing-and-discussion).

## If your client cannot open a browser

Run the server on a computer where you have
[signed in](/guides/capturing-agents/#sign-in-on-a-machine). Set your client to start this command:

```bash
spantail mcp
```

It acts as you with the permissions you gave that computer. Here your client can also import work entries
from a [JSONL file](/guides/tools/cli/#bulk-import-jsonl).
