---
title: Account & preferences
description: Your profile, sign-in, GitHub account, agents, and devices and apps.
---

Your own settings live in **Settings**. Open it with the **Settings** cog at the
bottom of the sidebar. Its left rail groups the pages into **Account**,
**Workspace**, and **Instance**; this page covers the **Account** ones, which
are yours alone.

![Settings with the Account group of its left rail; the Profile page
open.](../../../assets/account/01-settings-hub.png)

## Profile

- **Profile photo** — shown wherever your work appears.
- **Language** — English or Japanese.
- **Theme** — system, light, or dark.
- **Timezone** — for example `Asia/Tokyo`. Work-entry dates are frozen in your
  timezone when you write them, and reports resolve relative date ranges in it.
  Unset means UTC.

A choice saves at once.

![The Profile page with the profile photo, display, and timezone
cards.](../../../assets/account/02-preferences.png)

## Sign-in

Add a **Google** or **GitHub** account to sign in with — we recommend one of
them — and change your **password** (other browsers are signed out). What is
offered depends on your instance: if it has password sign-in off, there is no
password here.

You can remove an added account as long as you have another way to sign in. One
your instance no longer offers can always be removed.

## GitHub account

The GitHub account Spantail uses to know that an `@spantail` comment is yours.
It is separate from signing in with GitHub. See
[Setup GitHub Integration](/getting-started/github/).

## Agents

Your **agents** are registered automatically from the AI provider account your
activity reports; there is nothing to add.

- Each **subscription seat** is its own agent per product, named after the
  product — "Claude Code", "Codex". Later seats of one product are numbered
  ("Claude Code 2").
- **API-key use**, Bedrock and Vertex included, is one agent per product —
  "Claude Code - API".
- Your **unknown agent** for a product — "Claude Code - Unknown" — takes
  activity whose account is not known. A session moves to its real agent once
  its account becomes known.

**Rename** gives an agent your own name; clear it to go back to the built name
(in English in every language). Everyone who can see an agent's activity sees
its name and product. The account details — kind, plan, and account id — are
shown here, to you only.

**Record session titles** is on by default. Turn it off to stop recording the
titles of your [sessions](/guides/capturing-agents/#session-titles); titles
already recorded are kept.

## Devices & apps

- **Signed-in devices** — the machines you have signed in on, with when each was
  signed in and last used and how many sessions it sent. Each holds two tokens:
  the ingest token its agents send with and the device API token its CLI uses.
- **Environment tokens** — ingest tokens you issue with **Add token** for places
  where nobody can sign in, such as CI. See
  [Signed-in devices](/guides/capturing-agents/#signed-in-devices).
- **Approved apps** — apps you allowed to use Spantail as you on the consent
  screen, such as an [MCP client](/guides/tools/mcp/#authenticate) or an
  [OAuth app](#oauth-apps).

Each row shows its [access](/api/authentication/#access). Its ⋯ menu changes
the access (from the next request on), deletes the sessions a device sent, or
revokes it. Revoking stops it at once; an app has to ask for your approval
again.

## OAuth apps

An instance admin can register **OAuth apps**: integrations and scripts that
call Spantail as the person who approves them (see
[OAuth apps](/admin/oauth-apps/)). You approve one on the consent screen, which
names the app and the scopes it asks for — **Read**, **Write**, **Administer**.
Untick any you do not want to give; **Administer** is never ticked for you.
Under **Access**, keep **All** or limit the app to some workspaces or projects.

- A **web app (server)** sends you to Spantail to sign in and approve, then back to
  the app.
- A **script / CLI** app shows a code and a URL. Open the URL (`/device` on your
  Spantail instance), enter the code, sign in, and approve. Enter a code only
  when you started the app yourself and the code matches the one it shows.

An approved app is listed under **Settings → Devices & apps**. If an admin
deletes the app, it stops for everyone and leaves the list.
