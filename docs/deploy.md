# Deploying and upgrading

**The Deploy to Cloudflare button** is the supported way to install Spantail. It copies `apps/web`
into a new repository and deploys it; the
[Setup Guide](https://docs.spantail.com/self-hosting/deploy/) walks through it, and
[`apps/web/README.md`](../apps/web/README.md), which the copy carries, describes that repository and
how to upgrade it.

**A fork connected to Workers Builds** is deprecated in `v2.0.0`: do not set up a new instance this
way. An existing one keeps working, until it moves, with the settings it has: path `apps/web`,
deploy command `pnpm run deploy:ci`, and the build variable `D1_DATABASE_ID`. Upgrade it with **Sync
fork**, which migrates the database and deploys.

This is the operational runbook for **deploying and upgrading a self-hosted Spantail instance by
hand**, from a git checkout, using Wrangler. It is the engineer-facing companion to the user-facing
[Setup Guide](https://docs.spantail.com/self-hosting/) (concepts, first-time setup, and the
configuration reference) and to [`releasing.md`](./releasing.md) (how the product is versioned).

It also covers the **upgrade to `v2.0.0`** and backup/rollback, which apply to every path. It does not
restate the conceptual setup or the configuration reference — it links to them.

All examples are instance-agnostic. Replace `spantail-db`, database IDs, and origins with your own.

## Prerequisites

- Node, pnpm, and Wrangler per the [requirements](https://docs.spantail.com/self-hosting/).
- Wrangler authenticated against your Cloudflare account — either `wrangler login`, or
  `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` in the environment (the token needs Workers
  Scripts, D1, and R2 edit permissions).
- A Cloudflare Workers plan. Spantail runs on **Workers Free**, but **Workers Paid** (USD 5 a
  month) is recommended. In normal use, most requests take more than the 10 ms of CPU time Workers
  Free allows per request. Cloudflare tolerates an occasional overrun, but a Worker that keeps
  exceeding the limit can have its requests stopped with
  [Error 1102](https://developers.cloudflare.com/workers/platform/limits/#cpu-time). Requests per
  day stay far below the Free limit of 100,000.

## Set up a deploy repository

Deploy from your own copy of the repository with your instance's configuration committed to it, and
track the public repo as `upstream` so you can pull new releases:

```bash
git clone <your-repo-url> spantail && cd spantail
git remote add upstream https://github.com/spantail/spantail.git
```

The only committed change to the source tree is the configuration below — non-secret IDs, so it is
safe to commit. If that configuration must stay private, use a **private** repository: a GitHub fork
of a public repo is itself public. Pull later releases by merging from `upstream` (see
[Upgrading](#upgrading-an-existing-instance)).

## Initial deploy

For a fresh instance, create the Cloudflare resources, point the config at them, then migrate and
deploy. The [Deploy to Cloudflare](https://docs.spantail.com/self-hosting/deploy/) guide is the
narrative version of these steps.

1. **Create the D1 database and the R2 bucket.**

   ```bash
   wrangler d1 create spantail-db
   wrangler r2 bucket create spantail-uploads
   ```

2. **Point `apps/web/wrangler.jsonc` at them.** It ships with placeholder IDs and holds only
   **non-secret IDs** (secrets go through `wrangler secret put`); the
   [configuration reference](https://docs.spantail.com/self-hosting/configuration/) documents every
   field. Edit, at minimum:

   - **`d1_databases[].database_id`** — the ID returned by `wrangler d1 create` above. There is a
     single top-level `d1_databases` block (no named environments).
   - **`r2_buckets[].bucket_name`** — match the bucket you created.

   You do not need to set `APP_ENV`: `pnpm run deploy` passes `--var APP_ENV:production`, so a
   by-hand deploy always runs in production mode. The committed default stays `development` (mail
   routes to an in-memory dev outbox locally).

3. **Set the session secret.**

   ```bash
   pnpm -C apps/web exec wrangler secret put BETTER_AUTH_SECRET    # >= 32 chars, e.g. openssl rand -base64 32
   ```

4. **Deploy.** This builds the app, applies all migrations to the new database, and deploys.

   ```bash
   pnpm run deploy
   ```

Finally, set `BETTER_AUTH_URL` if the instance answers at more than one address (see the
[configuration reference](https://docs.spantail.com/self-hosting/configuration/)), and finish in the
[setup wizard](https://docs.spantail.com/self-hosting/setup-wizard/) — the first person to sign up
becomes the instance administrator.

> Use `pnpm run deploy`, not `pnpm deploy`: the latter collides with pnpm's built-in `deploy`
> command. If `wrangler` invoked from the repo root misbehaves, run it scoped to the app:
> `pnpm -C apps/web exec wrangler <args>`.

## Upgrading an existing instance

A new release may add database migrations. Spantail keeps migrations **additive and
backward-compatible** wherever possible, so the standard flow is **back up → deploy**; the deploy
command migrates first.

1. **Pull the target release and install.** With the public repo tracked as `upstream`:

   ```bash
   git fetch upstream --tags
   git merge vX.Y.Z             # a release tag; or `git merge upstream/main` for the latest
   pnpm install
   ```

   Resolve any conflict in `apps/web/wrangler.jsonc` by keeping your IDs and taking upstream's
   structural changes. (Deploying from a plain clone of the public repo instead of your own copy?
   Use `git fetch --tags && git checkout vX.Y.Z`.)

2. **See what changed**, especially new migrations.

   ```bash
   git log --oneline v<old>..v<new>
   ls apps/web/migrations    # new NNNN_*.sql files since your last deploy
   ```

   Applied migrations are tracked in D1's `d1_migrations` table, so the deploy runs
   only the ones the database has not seen yet — it is idempotent and safe to re-run.

3. **Back up the remote database first.** A migration mutates production data; take an export before
   applying it, as one file for the tables and one for the data. They are written next to your
   checkout, not into it:

   ```bash
   pnpm -C apps/web exec wrangler d1 export DB --remote --no-data --output=../../../spantail-schema.sql
   pnpm -C apps/web exec wrangler d1 export DB --remote --no-schema --output=../../../spantail-data.sql
   ```

   [Rollback](#rollback) uses D1 Time Travel first, and this backup when the upgrade is too long ago
   for it.

4. **Migrate and deploy.**

   ```bash
   pnpm run deploy
   ```

   It builds, applies the new migrations (`pnpm db:migrate:remote` runs that step alone), and deploys
   the new Worker. **Order matters: migrate before deploy.** The new code expects the new schema, and
   additive migrations (new columns or indexes) are invisible to the still-running old Worker, so the brief
   window between the two steps is safe. A genuinely breaking schema change would need a maintenance
   window and a different sequence; the release notes call that out when it happens.

5. **Verify.** Smoke-test the main screens and exercise whatever the release changed.

### Upgrading to `v2.0.0`

`v2.0.0` carries V1 AI agent sessions over to the V2 model and retires registered agents and their
Agent Access Tokens (see [`data-model.md`](./data-model.md#migration-from-v1)). Work entries and
reports are never lost in the upgrade; back up first all the same. The flow above applies, with
these additions.

- **What the migrations do.** `0020`–`0023` copy every V1 session and its model calls into the V2
  tables and add up each session's tokens; `0024` drops the agent-token table and the instance's
  agents switch. `0034` then drops the V1 agent tables (`agents`, `agent_entries`,
  `agent_events`); nothing references them, so work entries and reports are untouched.
- **How long it takes.** The copy is split into many statements, each bounded by an id range, so
  no single statement nears D1's 30-second query limit. On a test database of 20,000 V1 sessions
  and 930,000 model calls (about 790 MB) the whole upgrade took about 25 seconds, with no
  statement over about a second; a few hundred sessions take a few seconds.
- **Very large instances: dry-run first.** If your instance has hundreds of thousands of V1 model
  calls or more, rehearse the migration on a scratch copy of the database before upgrading:

  ```bash
  cd apps/web
  pnpm exec wrangler d1 export DB --remote --no-data --output=../../../spantail-schema.sql
  pnpm exec wrangler d1 export DB --remote --no-schema --output=../../../spantail-data.sql
  pnpm exec wrangler d1 create spantail-dry-run
  pnpm exec wrangler d1 execute spantail-dry-run --remote --file=../../../spantail-schema.sql
  pnpm exec wrangler d1 execute spantail-dry-run --remote --file=../../../spantail-data.sql
  pnpm exec wrangler d1 migrations list DB --remote   # the first one listed starts the loop
  for f in migrations/00{14..33}_*.sql; do            # 14 when upgrading from v1.3.0
    pnpm exec wrangler d1 execute spantail-dry-run --remote --file="$f" || break
  done
  cd ../.. && pnpm db:check-v1-migration --remote --database spantail-dry-run
  pnpm -C apps/web exec wrangler d1 delete spantail-dry-run
  ```

  If Wrangler offers to add the new database to your configuration, answer no.

  A statement that fails with a timeout there would fail the same way on the real database; stop
  and report it instead of upgrading.
- **Check the carry-over on a dry run.** `pnpm db:check-v1-migration` compares the V1 sessions
  with their V2 copies — counts per user, workspace, and project, start times, tokens per kind,
  model calls, work-entry links — and exits non-zero when a figure that must match does not. It
  reads the V1 tables, which `0034` drops, so run it on the dry-run copy above, whose loop applies
  the migrations up to `0033` (the check needs the columns `0025` and `0033` add) and stops before
  `0034` — not after the real upgrade. Run it before migrating to see what to expect.
- **Count before and after.** Note the counts of work entries, reports, report versions,
  deliveries, share links, comments, and reactions before migrating, and compare them after.
- **Keep migrate and deploy back to back.** This upgrade is not additive: until the new Worker is
  deployed, the old one fails on the dropped agent-token table and agents switch. The deploy
  command runs both steps, by hand and in Workers Builds alike.
- **The API moves to `/api/v2`.** Every `/api/v1` path answers `410 gone`, so the CLI must be
  `2.0.0` or later, and scripts and SDK clients of your own move to `/api/v2`. Nothing to
  reconfigure on the instance: the GitHub App (`/api/github`), sign-in with Google or GitHub
  (`/api/auth`), MCP (`/mcp`), and share links (`/share`) keep their URLs. OpenTelemetry ingest
  moves to `/api/otlp`, which `spantail signin` writes on each device. Migration `0032` points
  stored workspace logos and project icons at `/api/v2`.
- **Report templates read V2 agent activity.** The agent fields of report templates change
  (see [`report-templates.md`](./report-templates.md#available-data)): `agents` and
  `agent_entries` are gone, replaced by `agent_sessions`. The `agent_groups` and `totals.agents`
  keep their names but take the V2 shape: tokens come only per agent (never totalled across
  agents), and unknown quantities are `nil` with a count of the sessions that left them unknown.
  `0031` updates the starter templates (Daily report, Weekly report, Monthly report) an admin
  has not edited. An edited starter, or a template of your own, that uses the old fields leaves
  its agent section out until it is changed. Saved and sent reports keep their content.
- **Tell your users to sign in again.** The V1 Claude Code plugin stops sending the moment the
  instance is upgraded, and activity from then on is not recorded until each user signs in again. On
  every device, each user installs or updates the CLI (`npm install --global spantail`), runs
  `spantail signin`, and restarts Claude Code and Codex; in Codex, they then run `/hooks` and trust
  the Spantail hooks. The plugin is optional and recording does not need it: only those who keep
  using it update it as well. See
  [Upgrading from V1 to V2](https://docs.spantail.com/self-hosting/deploy/#upgrading-from-v1-to-v2).
- **Rolling back** to `v1.x` restores the database (below), so activity captured by V2 since the
  upgrade is lost.

### Rollback

A schema migration does not roll back automatically. To revert:

1. Restore the database to a time just before the upgrade, with
   [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/). It reaches back
   7 days on the Workers Free plan and 30 days on the Workers Paid plan.

   ```bash
   pnpm -C apps/web exec wrangler d1 time-travel restore DB --timestamp=2026-12-17T09:00:00Z
   ```

2. Redeploy the previous version. After the checkout, make sure that `apps/web/wrangler.jsonc` holds
   your own names and IDs.

   ```bash
   git checkout v<old>
   pnpm install
   pnpm run deploy
   ```

If the upgrade is too long ago for Time Travel, use the backup. It loads only into a new, empty
database, not into the one that still has its tables. In place of step 1, create a database and load
the two files in this order. If Wrangler offers to add the database to your configuration, answer no.

```bash
pnpm -C apps/web exec wrangler d1 create spantail-restored
pnpm -C apps/web exec wrangler d1 execute spantail-restored --remote --file=../../../spantail-schema.sql
pnpm -C apps/web exec wrangler d1 execute spantail-restored --remote --file=../../../spantail-data.sql
```

In step 2, before you deploy, set `database_name` and `database_id` in `apps/web/wrangler.jsonc` to
the new database's name and ID.

`wrangler deployments list` / `wrangler rollback` can also revert the Worker, but that reverts only
code — not schema, which is why the database restore comes first.
