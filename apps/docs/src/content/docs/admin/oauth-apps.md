---
title: OAuth apps
description: Register the tools and scripts that use the API as the people who allow them.
---

After this page a tool or script of your own can use Spantail's [API](/api/) as the people who allow it.

Open **Settings → OAuth apps**. Only instance admins see it, so people who write a script of their own ask you to
register it.

![The OAuth apps page: each app with its kind, how many people allowed it, and what it may
ask for.](../../../assets/admin/oauth-apps.png)

Registering an app gives it no access by itself. Each person allows it first, and it then acts as that
person. It can never do more than they can.

You don't need to register AI clients that connect over [MCP](/guides/tools/mcp/), or the CLI.

## Register an app

Choose **Register app** and fill in:

- **Name** — people see it when they allow the app.
- **Kind** —
  - **Web app (server)** runs on a server and signs people in through a web page. It gets a secret.
  - **Script / CLI** has no browser. People allow it with a code it shows. It has no secret.
- **Return URL** (web apps) — where people go back to after allowing the app. HTTPS, one per line.
- **What it may ask for** — **Read**, **Write**, and **Administer**. Choose only what the app needs. A person can
  allow less. **Administer** is never checked for them by default.

Spantail then shows the **Client ID** and, for a web app, the **Client secret**. Copy the secret now; it can't be
shown again. Give them to the app's developer, with a link to
[OAuth apps in the API Reference](/api/authentication/#oauth-apps).

## Reissue a secret

If a secret is lost or leaked, choose **Reissue secret…** in the app's **⋯** menu. The old one stops working at once.
People don't need to allow the app again.

## Delete an app

Choose **Delete app…** in its **⋯** menu. The app stops working for everyone at once. To use it again, register it as a
new app and have each person allow it again.

A person who wants to stop an app only for themselves does so in
[Devices & apps](/guides/account-preferences/#devices--apps).
