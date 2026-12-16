---
title: User Guide overview
description: What Spantail records, and where to find the page that covers the part you need.
---

Spantail is a work observability platform. It records what people do as **work
entries**, captures AI-agent activity as **agent activity**, and turns both into
**reports** you can send, share, and discuss. It is self-hosted — one
deployment, on your own Cloudflare account, serving one organization.

This guide is for everyone who uses Spantail day to day. Managing workspaces,
projects, members, and instance settings lives in the
[Admin Guide](/admin/); deploying and operating the instance lives in the
[Setup Guide](/self-hosting/).

## The vocabulary

These are the words Spantail uses, in the app and throughout this documentation. Each term is the
word the app shows; where developer and admin documentation uses a more precise term, it follows
in parentheses.

| Term | What it is |
|---|---|
| **Instance** | One deployment of Spantail, running on your own Cloudflare account and serving one organization. |
| **User** | A person who uses Spantail. A user signs in with a Spantail account and can belong to several workspaces. |
| **Workspace** | An organizational unit (a team, department, or client). You can belong to several. |
| **Project** | A subdivision of a workspace, told apart by its icon. Work entries and agent activity can be placed in a project or left workspace-wide. |
| **Work entry** | A record of human work: a date, duration, title, note, and tags, plus any number of GitHub issues and pull requests (separate from tags). Work entries and agent activity link many-to-many. You **log work** to create one. |
| **Linked repository** (repository mapping) | A GitHub repository linked to a project under **Settings → GitHub repositories** by a workspace admin. Work logged from it with the GitHub integration, and agent activity in it, go to that project. A repository is linked to one project across the instance. Linking is always called **link** (never "map"); a **link file** in a repository is a separate, per-repository choice of destination. |
| **Agent** | What you have work done through, registered from one of your AI provider accounts and running on it. It belongs to you and is used across workspaces. Agent activity is filtered and totalled per agent, and tokens are never added up across agents (except on a project's daily and per-member charts, which show trends). An agent's name and product are visible to everyone who can see its activity. |
| **AI provider account** | The contract an agent runs on — a subscription seat or an API key. It is recognized from the activity that arrives and registered automatically; there is nothing to add. An agent is registered from one account for each product used with it: each seat becomes its own agent per product, while API-key use (including Bedrock and Vertex) is gathered into one agent per product. The account's details (id, plan) are visible only to you. The app never calls it an "account"; it shows the **agent** that uses the account instead. |
| **Product** (AI agent product) | The AI coding tool, such as Claude Code or Codex. It is an attribute of agent activity, shown by the product's name. |
| **Unknown agent** | The one agent per user and product that takes activity whose account is not known (for example, activity that arrives only through hooks, without OpenTelemetry). It is named "<product> - Unknown", such as "Claude Code - Unknown". |
| **Agent activity** (AI agent session) | One run of an agent, captured automatically and shown on Home and project pages alongside work entries. On screens one run is a **session**; **Agent activity** names the activity as a whole and the page. The page of the same name shows your agent activity per workspace (Other included), per agent, and per bot; it is per user and spans workspaces. It goes to the workspace (and project) that an explicit choice or a repository rule names, or to **Other**. |
| **Agent time** | How long an agent spent generating responses and running tools in its activity — not the time it waited for a person. It is shown as unknown, never as 0, when the agent has not reported it. Elapsed time (start to end) is a different number. |
| **Bot** | The collective term for agents that act autonomously and proactively — for example an Orca bot. A bot's activity is part of your agent activity: the bot belongs to you, not to a workspace, and can work across workspaces. It is known by the name it gives itself when it reports its activity, and that activity shows with the bot's name wherever it goes — where any other activity would. |
| **Other** | Agent activity that belongs to no workspace — ordinary activity that no explicit choice or repository rule places. It is not a state to fix. Only you can see it. |
| **Sign-in** | Signing in to Spantail once on each machine, which gives it an **ingest token** and a **device API token**. One sign-in captures that machine's Claude Code and Codex activity as yours and lets its CLI act as you. |
| **Signed-in device** | A machine you have signed in on. It is listed, with the environment tokens you issued and your approved apps, under **Settings → Devices & apps**, where you revoke them; a device's name is only a label. What a revoked device sent can be found and deleted. |
| **Approved app** (connected app) | An app you allowed, on the consent screen, to use Spantail as you — such as an MCP client like Claude or Claude Code. It can do only what you allowed (read, write, administer) within its **access**, never more than you can, and is listed and revoked under **Settings → Devices & apps**. |
| **OAuth app** | An integration or script an instance admin registered so it can call Spantail as the people who approve it. A **web app (server)** signs people in through the browser and keeps a secret; a **script / CLI** app has no secret and has people enter a code it shows. Once you approve it, it is one of your approved apps. |
| **Environment token** | An ingest token you issue under **Settings → Devices & apps** and place in an environment where nobody can sign in, such as CI. It has a label and, unless you choose none, an expiry, and is listed and revoked under **Settings → Devices & apps**. Activity it sends is yours. |
| **Device API token** | The credential the CLI on a signed-in machine uses to read and write as you — its commands and its local MCP server, which the Claude plugin uses. It is issued with the machine's ingest token in the same sign-in, never goes to the agents, has only the permissions you ticked when approving it (administer never by default) within the machine's **access**, and is revoked with the machine. |
| **Access** | Which workspaces and projects a signed-in device or approved app can reach: **All** (the default), or **Only selected** — whole workspaces (including projects added later and work without a project) or chosen projects. You choose it when approving and change it under **Settings → Devices & apps**. It only narrows what you can reach. |
| **Ingest token** | A write-only credential that sends agent activity to Spantail. It is issued when you sign in on a machine and belongs to you. For an environment where nobody can sign in, you issue an **environment token** yourself and place it there. |
| **Report** | A snapshot built from a template, filters, and a date range — readable, shareable, and discussable. |
| **Starter templates** | The seeded catalog every instance begins with: **Daily report**, **Weekly report**, and **Monthly report**. Daily report is the initial default. |
| **Share link** | A read-only link to a report, for people outside Spantail. Creating one is **sharing** the report. |
| **Message** | Something delivered to you inside Spantail — today, a report someone **sent** you. Messages sit in **folders**: Inbox, Starred, Sent, Archive, Trash. |

## Start here

New to Spantail? The Getting started hands-on takes you from an empty Cloudflare
account to a report in your inbox, then wires up the two places work already
happens.

- [Quick start](/getting-started/) — deploy an instance, log a day of
  work, and send yourself the report.
- [Setup Claude Plugin](/getting-started/claude-code/) — capture your
  Claude Code sessions automatically.
- [Setup GitHub Integration](/getting-started/github/) — log work by
  commenting on an issue.

## What this guide covers

**Core features** — the web app, day to day:

- [Logging work](/guides/logging-work/) — record and edit work entries.
- [Home & project pages](/guides/projects-timeline/) — your own work on Home,
  and everyone's work on a project's page.
- [Reports & messages](/guides/reports/) — create, send, share, and discuss reports.
- [Capturing agent activity](/guides/capturing-agents/) — sign in on each machine
  and capture your agent activity.
- [Capturing agent activity in CI](/guides/capturing-ci/) — send Claude Code's
  activity from GitHub Actions with an environment token.

**Your account** — settings that are yours alone:

- [Account & preferences](/guides/account-preferences/) — devices and apps,
  language, theme, and timezone.
- [Keyboard shortcuts](/guides/keyboard-shortcuts/).

**Clients** — the same API from outside the web app:

- [CLI](/guides/tools/cli/) — the `spantail` command-line client.
- [MCP](/guides/tools/mcp/) — remote and stdio servers for AI clients.
- [Claude Plugin](/guides/tools/claude-plugin/) — capture Claude Code sessions,
  and log work from inside Claude Code.
- [GitHub Integration](/guides/tools/github-integration/) — log work from an
  issue or a pull request.

Automating Spantail directly over HTTP is covered in the
[API Reference](/api/).
