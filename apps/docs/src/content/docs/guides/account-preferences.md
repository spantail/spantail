---
title: Account & preferences
description: API tokens, agents, signed-in devices, language, theme, and timezone.
---

Your personal settings — profile, preferences, sign-in methods, API tokens, agents, and
signed-in devices —
live in the **Settings hub**. Open it with the **Settings** cog at the bottom of
the sidebar. The hub has a left sub-nav grouping every section; this page covers
the **Account** ones.

![The Settings hub with its left sub-nav; the Account section
selected.](../../../assets/account/01-settings-hub.png)

## Preferences

The **Preferences** page holds:

- **Profile photo** — an avatar, shown wherever your work appears.
- **Language** — the UI language (English or Japanese).
- **Timezone** — an IANA timezone (for example `Asia/Tokyo`). This matters:
  work-entry dates are frozen in your timezone when you write them, and reports
  resolve relative date ranges in it. Leaving it unset means UTC.
- **Record agent activity titles** — on by default. Turn it off to stop recording
  the titles of your [agent activity](/guides/capturing-agents/#session-titles);
  titles already recorded are kept.
- **Theme** — system, light, or dark.

![The Preferences page with the profile photo, language, timezone, and theme
controls.](../../../assets/account/02-preferences.png)

## Authentication

Manage your **password** and your connected **Google / GitHub** accounts. The
available options depend on what your instance enabled.

## API tokens

To use the [CLI](/guides/tools/cli/), [MCP](/guides/tools/mcp/), or the REST API,
create a **personal API token** under **Settings → API tokens**.

- Choose a **scope**: read, write, or admin. Read and write are enough for
  logging work and running reports.
- The token value is shown **once**, at creation — copy it then. If you lose it,
  revoke it and create a new one.
- Tokens can be **revoked** at any time.

![The API tokens page: a newly created token shown once, above the list of
existing tokens.](../../../assets/account/03-tokens.png)

## Agents

Your **agents** are listed under **Settings → Agents**. There is nothing to add: an agent is
registered automatically from the AI provider account your activity reports.

- Each **subscription seat** is its own agent per product, named after the product — "Claude
  Code", "Codex". When you have several seats of one product, the later ones are numbered in the
  order they were registered ("Claude Code 2").
- **API-key use**, Bedrock and Vertex included, is one agent per product — "Claude Code - API".
- Your **unknown-account agent** for a product — "Claude Code - Unknown" — takes activity whose
  account is not known — including the sessions carried over from V1. A session moves to its real
  agent once its account becomes known.

Choose **Rename** to give an agent your own name; clear it to go back to the name built from the product. These built names are in English in every
language. Each
agent has a color picked from its id, the same everywhere. Everyone who can see an agent's
activity sees its name and product. The account details — kind, plan, and account id — are shown
on this page, to you only. The plan is the one the agent's latest session reported, so it may
change; a seat that changes plan stays the same agent.

## Signed-in devices

The machines you have signed in on are listed under **Settings → Signed-in devices**, with when
each was signed in and last used and how many sessions it sent. **Revoke** stops a device's token
at once; **Delete sessions** deletes everything it sent, revoked or not. See
[Signed-in devices](/guides/capturing-agents/#signed-in-devices) for when to use them.
