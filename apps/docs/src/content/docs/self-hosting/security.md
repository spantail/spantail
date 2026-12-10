---
title: Security
description: Secure-by-default behavior and self-hosting hardening.
---

Spantail is run by self-hosters, so an insecure default would be an insecure deployment. This
page summarizes the operator-facing parts of the security model. The full threat model is the
[`docs/security.md`](https://github.com/spantail/spantail/blob/main/docs/security.md) source of
truth in the repository.

## Fail closed by default

- The **session-signing secret is required and checked when auth code runs.** If
  `BETTER_AUTH_SECRET` is missing or shorter than 32 characters, any request that touches auth or
  session code errors out rather than signing forgeable sessions.
- **Optional integrations stay disabled until fully configured.** OAuth providers and email are
  unavailable unless their credentials are set — there is no half-configured surface.
- **`wrangler.jsonc` carries only non-secret IDs.** Secrets come from `wrangler secret` or
  `.dev.vars` (gitignored), never the repository.

## Captured content may be sensitive

Entry descriptions, notes, and agent event payloads are stored **verbatim** and can surface
downstream in reports, public share links, and sent messages. Treat them as potentially
secret-bearing:

- Don't put secrets in those fields, and don't emit secrets into agent logs.
- The reference Claude Code hook sends only compact **telemetry** (token usage and timing) —
  never your conversation transcripts or source code.

## Sharing is a capability URL

A public report share is reachable by **knowing its token** — there is no logged-in session
behind it, so the URL is a bearer secret. Shares are revocable, expirable, and can carry an
optional passcode. Because a stored snapshot is not re-filtered against live access, **revoke
existing shares when membership changes** if the historical content is sensitive.

## Custom domain behind Cloudflare Access

If you put the instance on a custom domain behind Cloudflare Access, Access is only a boundary
when it is the sole way in. By default every deploy keeps the Worker reachable at its
`*.workers.dev` URL (and its Version and Preview URLs), which bypass Access — the app still
requires sign-in, but SSO, device posture, and IP rules do not apply there. Deploy with the
`WORKERS_DEV=false` build variable to turn those URLs off and keep them off across Sync fork
upgrades; see [Custom domain behind Cloudflare Access](/self-hosting/deploy/#custom-domain-behind-cloudflare-access)
for the steps. With [sign-in through Cloudflare Access](/self-hosting/configuration/#sign-in-through-cloudflare-access)
on, Spantail verifies the Access token on every sign-in — its signature, team and application —
and never trusts the header alone, since a bypassed path or any other way in could carry a
forged one.

## Harden the repository (if you fork)

On a public or forkable repository, enable — both free on public repos:

- **GitHub secret scanning** (detects credentials already in the repo and its history), and
- **push protection** (blocks a recognized secret from being pushed in the first place).

Register a custom pattern for Spantail's own token formats so a leaked instance token is caught:

```
spantail_(pat|aat)_[A-Za-z0-9_-]{43}
```

## Learn more

- [`docs/security.md`](https://github.com/spantail/spantail/blob/main/docs/security.md) — the full threat model.
- [`docs/permissions.md`](https://github.com/spantail/spantail/blob/main/docs/permissions.md) — who can read and write each resource.
