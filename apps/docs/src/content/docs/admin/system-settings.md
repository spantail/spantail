---
title: System settings
description: Configure email delivery and sign-in methods, and see the version.
---

The **Instance** group in Settings holds the instance-wide administration, for **instance admins
only**. **Users**, **GitHub App**, **OAuth apps**, and **Report templates** have their own pages
([Users](/admin/users), [GitHub integration](/admin/github-integration),
[OAuth apps](/admin/oauth-apps), [Report templates](/admin/report-templates)); this page covers
**Email & sign-in**, and **About Spantail** at the foot of the rail.

The credentials these depend on — the Email Service binding and OAuth client secrets — are set once
at deploy time, not in this UI. See [Configuration](/self-hosting/configuration) in the Setup Guide.

## Email & sign-in

**Settings → Email & sign-in.** Each card shows its state in one word: **On**, **Needs setup**, or
**Off**. A switch applies at once; typed fields save with the card's **Save**.

### AI agents

There is no switch for agent activity. Capturing it needs no administrator setup: nothing is
captured until a user [signs in on a machine](/guides/capturing-agents/#sign-in-on-a-machine), so
each user opts in for themselves, and only the machines they sign in on send anything. To turn capture
off for a whole deployment — one where anyone can sign up, such as a public demo — set
`AGENT_INGEST_ENABLED` to `false` (see [Configuration](/self-hosting/configuration/)).

:::note[Upgrading from V1]
V1 had an **AI agents** switch here, off by default. V2 removes it: on an instance that had it
off, users can connect their machines and capture their agents' activity after the upgrade.
:::

### Email

Controls whether Spantail sends mail (invitations, password resets, report delivery). It uses
Cloudflare Email Service and needs a Workers Paid plan; it is off by default.

Delivery only works after **Email Sending** is set up on the Cloudflare account that runs the
Worker. The From address's domain must be a zone on that account; onboard it under
**Compute & AI → Email Service → Email Sending → Onboard Domain** (this adds the required SPF
and DKIM DNS records) or with `npx wrangler email sending enable <domain>`. The From address
below must use the onboarded domain. See the
[Email Service getting-started guide](https://developers.cloudflare.com/email-service/get-started/).

- **Send email** — turn delivery on or off.
- **Sender address** — required for delivery. Turning email on without a saved one shows
  **Needs setup** until you save it.
- **Sender name** — an optional friendly name. When email is **off**, user onboarding switches to direct account creation with a
one-time temporary password instead of emailed invitations (see
[User management](/admin/users#adding-users)).

![The Email & sign-in page: the Email card with its switch and sender
fields.](../../../assets/admin/features-email.png)

### Sign-in methods

Password sign-in is always on. Users can also sign in with **Google** or **GitHub**.

- **Per-provider switch** — turn Google and GitHub on independently. A provider shows
  **Needs setup**, with its switch off, until its OAuth credentials are present in the
  environment. Registering the OAuth app with the provider and setting the client ID and secret on the
  Worker is covered in [Configuration → Social login](/self-hosting/configuration/#social-login).
- **Google: who can join without an invitation** — shown while Google is on; one domain per line. Google users in these domains can join
  **without an invitation**. Leave it empty to require an invitation for everyone; out-of-domain
  users can still be invited.

Social login stays unavailable until the instance has its first admin — a deliberate safeguard so
nobody can claim the instance through social sign-in before it is set up. See
[Security](/self-hosting/security) for the bootstrap rules.

![The Sign-in methods card: password, Google, and GitHub, and the self-join
domains.](../../../assets/admin/features-social.png)

## About Spantail

**Settings → About Spantail**, at the foot of the rail, is **visible to every user** — so anyone can
see which version the instance runs. It shows the running **Version**, a notice when a newer release
is out, links to the release notes and the docs, and the **Copyright**. There is nothing to
configure here.

![The About Spantail page showing the version, docs link, and copyright.](../../../assets/admin/system.png)
