---
title: User Guide overview
description: What Spantail records, and where to find the page that covers the part you need.
---

Spantail is a work observability platform. It records what people do as **work
entries**, captures AI-agent activity as **agent sessions**, and turns both into
**reports** you can send, share, and discuss. It is self-hosted — one
deployment, on your own Cloudflare account, serving one organization.

This guide is for everyone who uses Spantail day to day. Managing workspaces,
projects, members, and instance settings lives in the
[Admin Guide](/admin/); deploying and operating the instance lives in the
[Setup Guide](/self-hosting/).

## The vocabulary

These are the words Spantail uses, in the app and throughout this documentation.

| Term | What it is |
|---|---|
| **Workspace** | An organizational unit (a team, department, or client). You can belong to several. |
| **Project** | A subdivision of a workspace. Work entries can be assigned to a project or left workspace-wide. |
| **Work entry** | A record of human work: a date, duration, description, optional note, and tags. You **log work** to create one. |
| **Agent** | An AI coding tool, such as Claude Code or Codex, whose activity Spantail captures. Agents are not registered: you **connect** a machine, and the agents on it send their activity as yours. |
| **Connect** | Signing in to Spantail once on a machine, so that the agents on it send their activity. Connecting creates no agent record. |
| **Agent session** | One run of an agent, captured automatically and shown on the timeline alongside human work. It belongs to a workspace (or is unclassified) and has a user, a bot, or both. **Agent activity** is the collective term. |
| **Agent time** | How long an agent session's agent spent generating responses and running tools — not the time it waited for a person. It is shown as unknown, never as 0, when the agent has not reported it. Elapsed time (start to end) is a different number. |
| **Bot** | A named worker that takes jobs and runs agents — for example an Orca bot, a CI job, or a code-review bot on GitHub. A bot belongs to a workspace and is created automatically the first time it reports. A bot that acts for one user is a personal bot; one that acts for no particular user is a team bot. |
| **AI provider account** | The subscription seat or API key an agent runs on. It belongs to you, is recorded on an agent session whenever the agent reports it, and is added automatically the first time it is seen. |
| **Ingest token** | A write-only credential that sends agent activity to Spantail. A **user ingest token** is yours and is created when you connect a machine. A **workspace ingest token** is issued by a workspace admin for bots and belongs to no person. |
| **Unclassified** | The state of an agent session whose workspace could not be determined. Only you can see an unclassified session, and it stays until you assign it to a workspace (and, optionally, a project). |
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
- [Projects & timeline](/guides/projects-timeline/) — browse projects and your
  work timeline.
- [Reports & messages](/guides/reports/) — create, send, share, and discuss reports.
- [Capturing agent activity](/guides/capturing-agents/) — register agents and
  read their sessions.

**Your account** — settings that are yours alone:

- [Account & preferences](/guides/account-preferences/) — API tokens, language,
  theme, and timezone.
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
