---
title: OAuth apps
description: Register the integrations and scripts that call the REST API as the people who approve them.
---

An **OAuth app** is an integration or script that calls the [REST API](/api/) as a person, after
that person approves it in the browser. Only an instance admin registers apps, so the instance
decides which integrations exist; a person's own script needs an admin to register it too. Each
person who uses an app approves it on the consent screen, and the app then acts as them, within
the scopes and [access](/api/authentication/#access) they approved and never beyond their own
permissions.

**Settings → OAuth apps** is **instance admin only**.

## Kinds of app

| Kind | Signs people in with | Secret |
| --- | --- | --- |
| **Web app (server)** | The authorization code flow with PKCE: the app sends the person to Spantail, they sign in and approve, and Spantail sends them back to one of the app's redirect URLs. | Yes, shown once |
| **Script / CLI** | The device authorization grant: the app shows a code and a URL, and the person opens it in any browser, enters the code, signs in, and approves. For places without a browser, such as a terminal or a server job. | No |

## Registering an app

**Register app** asks for:

- **Name** — shown to people on the consent screen and in their devices and apps.
- **Kind** — web app (server) or script / CLI.
- **Return URL** (web apps) — HTTPS, one per line if there are several; the app can send people
  back only to these.
- **What it may ask for** — the scopes: **Read**, **Write**, and **Administer**. Each person
  still approves the app and can approve fewer. **Administer** is offered to people only if you
  allow it here, and is never ticked for them by default.

After registering, Spantail shows the app's **client ID** and, for a web app, its **client
secret**. Copy the secret then: it is never shown again. The client ID is also listed with the
app.

The list shows each app's name, its kind, when it was registered, how many people have approved
it, and the scopes it may ask for. An app never gets more than the person who approved it can do.

## Issuing a new secret

**Reissue secret…** in a web app's ⋯ menu issues a new secret and shows it once. It replaces the old one at
once: the app must use the new secret from then on. People's approvals, and the tokens they
already gave the app, are not affected.

## Deleting an app

**Delete app…** removes the app together with every person's approval of it and every token issued to
it, at once: the app stops working immediately for everyone. It cannot be undone; register the
app again to start over, and each person approves it again.

## How people use an app

People approve an app on the same consent screen as any other app, and see it in
**Settings → Devices & apps**, where they can revoke it. See
[Approving an app](/guides/account-preferences/#allow-an-app-to-act-as-you) in the User Guide. For the flows an
app's developer implements, see [OAuth apps](/api/authentication/#oauth-apps) in the API
Reference.
