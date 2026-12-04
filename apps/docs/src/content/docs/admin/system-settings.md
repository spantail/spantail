---
title: System settings
description: Configure email delivery, social login, and realtime updates.
---

The **System** group in Settings holds the instance-wide administration. **Users** and **GitHub**
have their own pages ([User management](/admin/users), [GitHub integration](/admin/github-integration));
this page covers the two that remain: the **Features** page, where the instance-wide switches live,
and the **System** page, which shows the version.

The credentials these features depend on — SMTP/email routing and OAuth client secrets — are set
once at deploy time as environment secrets, not in this UI. See
[Configuration](/self-hosting/configuration) in the Setup Guide.

## Features

**Settings → System → Features.** One page, **instance admin only**, gathering every instance-wide
feature switch: realtime updates, email, and social login. Each is a card you toggle and
**Save** independently.

![The Features page: the AI agents and Realtime updates
cards.](../../../assets/admin/features-agents-realtime.png)

### AI agents

There is no switch for agent activity. Capturing it needs no administrator setup: nothing is
captured until a user [connects a machine](/guides/capturing-agents/#connect-a-machine), so each
user opts in for themselves, and only the machines they connect send anything. To turn capture
off for a whole deployment — one where anyone can sign up, such as a public demo — set
`AGENT_INGEST_ENABLED` to `false` (see [Configuration](/self-hosting/configuration/)).

:::note[Upgrading from V1]
V1 had an **AI agents** switch here, off by default. V2 removes it: on an instance that had it
off, users can connect their machines and capture their agents' activity after the upgrade.
:::

### Realtime updates

A single switch for live updates over WebSockets.

- **On** — open browser tabs receive changes (new entries, projects, reports, messages) the
  moment they happen, without a reload.
- **Off** (default) — screens still refresh whenever a tab regains focus; nothing is pushed in
  between.

Each user's realtime hub is a Durable Object that hibernates between changes, so an open
connection uses Durable Object duration only while a change is relayed. A browser tab connects
only while it is visible: it disconnects a minute after it is hidden or after 30 minutes without
input, and catches up as soon as you return. Turning the switch off applies to new connections;
already-open tabs keep their connection until they reload.

### Email

Controls whether Spantail sends mail (invitations, password resets, report delivery). It uses
Cloudflare Email Service and needs a Workers Paid plan; it is off by default.

Delivery only works after **Email Sending** is set up on the Cloudflare account that runs the
Worker. The From address's domain must be a zone on that account; onboard it under
**Compute & AI → Email Service → Email Sending → Onboard Domain** (this adds the required SPF
and DKIM DNS records) or with `npx wrangler email sending enable <domain>`. The From address
below must use the onboarded domain. See the
[Email Service getting-started guide](https://developers.cloudflare.com/email-service/get-started/).

- **Enable email delivery** — turn delivery on or off.
- **From address** — the sender address (required to enable delivery).
- **From name** — an optional friendly sender name.

You cannot enable email without a From address — that guard prevents invitations from failing at
send time. When email is **off**, user onboarding switches to direct account creation with a
one-time temporary password instead of emailed invitations (see
[User management](/admin/users#adding-users)).

![The Features page scrolled to the Email card: the enable toggle and the From
address field.](../../../assets/admin/features-email.png)

### Social login

Lets users sign in with **Google** or **GitHub** in addition to email and password.

- **Per-provider toggle** — enable Google and GitHub independently. A provider can only be enabled
  once its OAuth credentials are present in the environment; until then it stays disabled with a
  hint. Registering the OAuth app with the provider and setting the client ID and secret on the
  Worker is covered in [Configuration → Social login](/self-hosting/configuration/#social-login).
- **Google self-join domains** — one domain per line. Google users in these domains can join
  **without an invitation**. Leave it empty to require an invitation for everyone; out-of-domain
  users can still be invited.

Social login stays unavailable until the instance has its first admin — a deliberate safeguard so
nobody can claim the instance through social sign-in before it is set up. See
[Security](/self-hosting/security) for the bootstrap rules.

![The Features page scrolled to the Social login card: the Google and GitHub toggles and the
self-join domains field.](../../../assets/admin/features-social.png)

## System

**Settings → System → System.** Unlike the rest of System, this page is **visible to every user**,
not just instance admins — so anyone can see which version the instance runs.

It shows the product name, the running **Version** (linked to the matching GitHub release), and the
**Copyright**. There is nothing to configure here.

![The System page showing the product name, version, and copyright.](../../../assets/admin/system.png)
