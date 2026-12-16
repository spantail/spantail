---
title: Glossary
description: What the words in the app and in this documentation mean.
---

Look up a word you met in the app or in this documentation. A name in parentheses is another name for the same
thing.

| Term | What it is |
|---|---|
| **Instance** | The Spantail your organization runs. |
| **User** | A person with an account on your Spantail. |
| **Workspace** | A place for a team, department, or client. It has its own members and projects, and you can be in several. |
| **Project** | A part of a workspace. Work entries and agent activity can be in a project, or in the workspace without one. |
| **Work entry** | A record of work a person did: the date, how long it took, a title, and optionally a note, tags, and GitHub issues or pull requests. You **log work** to make one. |
| **Linked repository** (repository mapping) | A GitHub repository that a workspace admin linked to a project. The work in it goes to that project. |
| **Agent** | The AI tool you have work done with, on one of your accounts: for example, Claude Code on your subscription. Agents appear on their own once they have done some work. People who can see an agent's activity see its name. |
| **AI provider account** | The subscription or API key an agent runs on. Only you see its details. |
| **Product** (AI agent product) | The AI tool itself, such as Claude Code or Codex. |
| **Unknown agent** | Where activity goes when Spantail can't tell which account it ran on, such as "Claude Code - Unknown". |
| **Agent activity** (AI agent session) | What your agents did, recorded automatically. One run of an agent is a **session**. |
| **Agent time** | How long an agent was working: writing responses and running tools. For Claude Code, time it waited for you is not counted. For Codex, time it waited for your approval is. **Unknown** means the agent did not report it. |
| **Bot** | An agent that works on its own, without you starting each run. Its activity is yours, and shows the bot's name. |
| **Other** | Where your agent activity goes when it belongs to no workspace. Only you can see it. There is nothing to fix. |
| **Sign-in** | Connecting your computer to Spantail, once. After that its agent activity is recorded as yours, and the `spantail` command works as you. |
| **Signed-in device** | A computer you signed in on. You can stop it at any time in **Settings → Devices & apps**. |
| **Allowed app** (connected app) | An app you allowed to use Spantail as you, such as Claude. It can do only what you allowed, and you can stop it at any time in **Settings → Devices & apps**. |
| **OAuth app** | A tool or script that an admin registered, so that people can allow it to use Spantail as them. |
| **Environment token** | A key you make in **Settings → Devices & apps** for a place where nobody can sign in, such as CI. Agent activity sent with it is yours. |
| **Device API token** | What lets the `spantail` command on your computer read and write as you. You get it by signing in, and it stops with the device. |
| **Access** | The workspaces and projects a signed-in device or allowed app can read and change. You choose it when you allow the device or app, and can change it later. |
| **Ingest token** | A key that can only send agent activity to Spantail. You get it by signing in. |
| **Report** | A document made from the work in a period, with a template. You can edit, share, and discuss it. |
| **Starter templates** | The report templates every Spantail begins with: **Daily report**, **Weekly report**, and **Monthly report**. |
| **Share link** | A link that lets people without an account read a report. |
| **Message** | A report someone sent you inside Spantail. Messages are in **folders**: Inbox, Starred, Sent, Archive, and Trash. |
