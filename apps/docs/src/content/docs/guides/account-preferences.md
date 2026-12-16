---
title: Account & preferences
description: Set your language and time zone, change how you sign in, and control which computers and apps act as you.
---

After this page you can change your own settings, and stop any computer or app that acts as you.

Open **Settings** at the bottom of the sidebar. The pages under **Account** are yours alone.

![Settings, open at the Profile page.](../../../assets/account/01-settings-hub.png)

## Profile

- **Photo** — shown next to your work.
- **Language** and **Theme** — apply only in the browser you are using.
- **Time zone** — decides which day your work lands on and what "today" means in reports. It is taken
  from your browser the first time.

## Sign-in

Add a **Google** or **GitHub** account to sign in with, or change your password. Changing it signs you out in
other browsers. You see only the ways your Spantail offers.

You can remove an account as long as another way to sign in is left.

## GitHub account

Tells Spantail which `@spantail` comments on GitHub are yours. It is not used for signing in. See
[Logging work from GitHub](/guides/tools/github-integration/).

## Agents

Lists the AI agents that have sent activity as you. They are added on their own: one for each
subscription of a product, and one for all its API-key use. An agent whose account is not known is shown as
"Unknown".

- **Rename** gives an agent a name you recognize. Everyone who can see its activity sees the name.
- **Record session titles** turns [titles](/guides/capturing-agents/#session-titles) on or off.

The plan and account of an agent are visible only to you.

## Devices & apps

Everything that can act as you, in one place.

![The Devices & apps page: signed-in devices, environment tokens, and approved
apps.](../../../assets/account/03-devices-apps.png)

- **Signed-in devices** — computers where you ran `spantail signin`. See
  [Capturing agent activity](/guides/capturing-agents/).
- **Environment tokens** — for places where nobody can sign in, such as CI. They can only send activity.
  See [Sending from CI, bots, and collectors](/self-hosting/agent-telemetry/).
- **Approved apps** — apps you allowed to use Spantail as you, such as Claude.

The ⋯ menu of each row can:

- **Change access…** — limit it to some of your workspaces or projects.
- **Delete its sessions…** — delete everything a device or a token sent, from every workspace. It cannot
  be undone.
- **Revoke** — stop it at once. Do this when a computer is lost or a token may have leaked. What it sent
  stays.

## Allow an app to act as you

An [AI client](/guides/tools/mcp/) or a tool your administrator registered asks for your permission
before it can use Spantail as you.

1. Sign in if asked. The page names the app.
2. Under **Allow it to**, untick what you do not want to give: **Read**, **Write**, or **Administer**.
   **Administer** is never ticked for you.
3. Under **Access**, keep **All workspaces and projects**, or choose some.
4. Choose **Allow**. Allow only apps you trust.

An app can never do more than you can. If it shows a code instead of opening this page, open the address
it shows and enter the code. Do this only for an app you started yourself.
