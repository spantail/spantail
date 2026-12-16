---
title: Configuration
description: Environment variables, secrets, and bindings.
---

This page is the reference for everything you configure on a Spantail instance. For the
step-by-step deploy flow, see [Deploy to Cloudflare](/self-hosting/deploy/).

## Secrets vs. variables

- **Secrets** are set with `wrangler secret put <NAME>` in production, or in
  `apps/web/.dev.vars` (gitignored) for local development. Never commit them.
- **Non-secret IDs and flags** live in `apps/web/wrangler.jsonc`.

This split is a security invariant: `wrangler.jsonc` may contain only non-secret IDs. See
[Security](/self-hosting/security/).

## Environment variables & secrets

Start from `apps/web/.dev.vars.example` for local development.

| Name | Required | Purpose |
| --- | --- | --- |
| `BETTER_AUTH_SECRET` | **Yes** | Signs session tokens. Must be **≥ 32 characters** — a missing or too-short value makes the Worker fail closed. Generate with `openssl rand -base64 32`. |
| `BETTER_AUTH_URL` | Optional | The canonical origin for email links, OAuth callbacks, and the OAuth authorization server that remote MCP clients sign in through (its issuer and the `/mcp` resource its tokens are bound to). Leave it unset to derive the origin from each request (enough for `*.workers.dev` and local dev); set it to pin a canonical origin behind a custom domain or a proxy that rewrites the host. |
| `GOOGLE_OAUTH_CLIENT_ID` | Optional | Makes sign-in with Google available. An admin still turns it on in the app. |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Optional | Paired with the Google client ID. |
| `GITHUB_OAUTH_CLIENT_ID` | Optional | Makes sign-in with GitHub available. |
| `GITHUB_OAUTH_CLIENT_SECRET` | Optional | Paired with the GitHub client ID. |
| `AGENT_INGEST_ENABLED` | Optional | Set to `false` to turn agent capture off for the whole deployment: signing in on a machine and sending agent activity are refused (`403`), and nothing is stored. Meant for an instance where anyone can sign up, such as a public demo. Unset, or any other value, keeps capture on. Set it like the secrets above (`wrangler secret put AGENT_INGEST_ENABLED`), so it survives redeploys. |
| `APP_ENV` | — | `development` / `production`, set in `wrangler.jsonc`. In any non-production value the mailer routes to an in-memory dev outbox instead of the real email service. |

Leaving a provider's credentials blank keeps it unavailable — there is no half-configured
sign-in.

## Sign in with Google or GitHub

We recommend that people sign in with Google or GitHub rather than a password. Each takes three steps: register an OAuth app with the provider, set
its client ID and secret on the Worker, then enable the provider in the app. You can configure
either provider or both.

**1. Register an OAuth app with the provider.** Use your instance's origin — the value of
`BETTER_AUTH_URL` if you set one, otherwise the origin the app is served from (its
`*.workers.dev` URL or custom domain) — in the callback URL:

- **Google** — in the Google Cloud console, create an **OAuth 2.0 client ID** of type
  **Web application**, with `<your-origin>/api/auth/callback/google` as an **Authorized
  redirect URI**. Official guide:
  [Setting up OAuth 2.0](https://support.google.com/cloud/answer/6158849).
- **GitHub** — under **Settings → Developer settings → OAuth Apps**, create a **New OAuth App**
  with `<your-origin>/api/auth/callback/github` as the **Authorization callback URL**. Official
  guide:
  [Creating an OAuth app](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app).

Both providers give you a **client ID** and a **client secret** on creation.

**2. Set the credentials on the Worker.** Store them as Worker secrets (each `put` prompts for
the value):

```bash
wrangler secret put GOOGLE_OAUTH_CLIENT_ID --name spantail
wrangler secret put GOOGLE_OAUTH_CLIENT_SECRET --name spantail
wrangler secret put GITHUB_OAUTH_CLIENT_ID --name spantail
wrangler secret put GITHUB_OAUTH_CLIENT_SECRET --name spantail
```

For local development, set the same names in `apps/web/.dev.vars` instead.

**3. Enable the provider in the app.** This is an in-app admin action — during the
[setup wizard](/self-hosting/setup-wizard/) or later from
[System settings](/admin/system-settings/#sign-in-methods) in the Admin guide. A provider's toggle
unlocks only once its credentials are present.

Once Google or GitHub is in use, an admin can also
[turn off password sign-in](/admin/system-settings/#turn-off-password-sign-in). Keep the credentials
in place after that: if neither provider has them any more, password sign-in comes back so the
instance can be recovered.

## Bindings

Defined in `apps/web/wrangler.jsonc`. Replace the placeholder IDs with the resources you create
in your Cloudflare account.

| Binding | Type | Role |
| --- | --- | --- |
| `DB` | D1 database | Primary database. Create with `wrangler d1 create spantail-db`. |
| `UPLOADS` | R2 bucket | User-uploaded media (avatars, workspace logos). Create with `wrangler r2 bucket create spantail-uploads`. |
| `USER_HUB` | Durable Object | Per-user realtime fan-out for invalidation signals over WebSockets. The hub hibernates between events, so an open connection accrues Durable Object duration only while a change is relayed. |
| `EMAIL` | Email Service | Outbound email. Inert until your account onboards a sending domain on a Workers Paid plan. |
| `INGEST_RATE_LIMITER` | Rate limiter | Per-credential cap (120 requests / 60s) on the untrusted ingest path, so a leaked token cannot flood D1. |
