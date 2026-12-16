# Engineering conventions

The conventions, architecture invariants, and Definition of Done every change follows. Written
for humans and coding agents alike; [`CLAUDE.md`](../CLAUDE.md) imports this file so a Claude
Code session starts with it in context.

Spantail is an open-source work observability platform on Cloudflare Workers + D1: log human
work and capture AI-agent activity as AI agent sessions (shown in the app as agent activity), then
turn them into reports.
A single Worker (`apps/web`) serves the REST API, the MCP endpoint, and the React SPA; the CLI and
the plugins are released from the same repository on their own cycles.

## Language rules

- Code, comments, commit messages, issues, and PRs: **English only**.
- This repository is public. Never reference internal systems, customers, or any non-public
  information in code, comments, commits, or issues.
- All user-facing UI strings go through i18n catalogs (`en`, `ja`). Never hardcode UI text.
  A feature is not done until both locales are provided.
- User-facing terminology — in the UI, the docs, and the marketing site — follows the
  [glossary](https://github.com/spantail/docs/blob/main/src/content/docs/guides/glossary.md) of the
  documentation site, which lives in its own repository,
  [`spantail/docs`](https://github.com/spantail/docs). The glossary is the single source of truth
  for what a thing is called in `en` and `ja`. When you name a new concept, add it there first. Code, the API, MCP, and the CLI follow it too: an agent is
  `agent`, and the AI coding tool it runs (Claude Code, Codex) is `product`.
- The glossary is written for people who use Spantail, so it says only what a word means. Concepts
  and credentials are specified in [`data-model.md`](./data-model.md). When you write UI text or
  docs:
  - A repository is **linked** to a project (`紐付け`), never "mapped" (`マッピング`). A **link
    file** in a repository is a different thing; do not shorten it to "link".
  - For one run of an agent, UI text and user docs say **session**. "AI agent session" is for
    developer and admin docs.

## Commands

Run from the repository root. `pnpm install` there also installs the web app and the CLI.

```bash
pnpm dev                # SPA + Worker dev server (Cloudflare Vite plugin, local D1)
pnpm test               # all tests of the web app and the CLI (vitest, Workers pool)
pnpm -C apps/web test <pattern>  # single test file (or -C packages/cli; do not add --)
pnpm lint               # biome check (use `pnpm lint:fix` to autofix)
pnpm typecheck          # tsc across all packages
pnpm quality            # dead code / unused deps (Knip) + architecture-boundary checks (dependency-cruiser)
pnpm db:generate        # drizzle-kit generate (after editing apps/web/src/db/schema)
pnpm db:migrate:local   # apply migrations to local D1
pnpm db:migrate:remote  # apply migrations to remote D1
pnpm db:seed [name]     # seed local D1 from apps/web/examples/<name>/db/seed + upload its r2/ to local R2 (default: demo)
pnpm db:seed:sql [name] # print a dataset's seed SQL to stdout/--out (relative to apps/web) for a remote D1 (pure; touches no DB or R2)
pnpm generate-import [name] # write apps/web/examples/<name>/import/work-entries.jsonl (gitignored) for `spantail entries import`
pnpm db:drop            # wipe local D1 state
pnpm db:reset           # db:drop → db:migrate:local (schema only, no seed; local only)
pnpm run deploy         # build, migrate the remote D1, wrangler deploy; `run` is required — see docs/deploy.md
```

## Repository map

The repository is not a workspace. `apps/web` and `packages/cli` are standalone projects, each with
its own `package.json`, lockfile, and pnpm settings (`pnpm-workspace.yaml`); the root holds only the
tooling that checks both (Biome, Knip, dependency-cruiser) and the scripts above.

| Path | Role |
|---|---|
| `apps/web/src/server` | Hono routes (`/api/v2`), MCP handler (`/mcp`), share views. Keep handlers thin. |
| `apps/web/src/client` | React SPA. File-based routes in `src/client/routes` (TanStack Router). |
| `apps/web/src/core` | Domain logic, Zod schemas, report engine. Runtime-agnostic — no Workers/DOM APIs. |
| `apps/web/src/db` | Drizzle schema and query functions. Migrations are in `apps/web/migrations`. |
| `apps/web/src/sdk` | Typed API client (reuses core schemas). |
| `apps/web/src/templates` | Default report-template catalog (`.liquid` files). Worker reads via `?raw`; the seed via `/node` (fs). |
| `apps/web/seed` | Tooling that seeds a local D1. |
| `apps/web/examples/<name>/db/seed` | Demo seed datasets (YAML) consumed by `pnpm db:seed <name>` (`demo`, `demo-ja`). |
| `packages/cli` | `spantail` CLI + stdio MCP server. A thin client of the REST API. |
| `plugins` | Plugins for AI coding tools, released to their marketplaces. |

## Architecture invariants

- **The web app stands on its own.** The Deploy to Cloudflare button copies `apps/web`, and only it,
  into a user's new repository, so nothing in it may depend on a file outside it — not code, not a
  config, not a lockfile. Inside it, shared code is imported as `#core`, `#db`, `#sdk`, and
  `#templates` (`imports` in its `package.json`). The dependency goes one way: the CLI bundles `core`
  and `sdk` from the web app, through `packages/cli/src/web` only. `pnpm quality` checks both rules,
  and CI builds a copy of `apps/web` taken out of the repository.
- **One API.** Web, CLI, and MCP are all clients of the same REST API. Business logic never
  lives in a client; it lives in `core` (`apps/web/src/core`). Route handlers: validate → call
  core/db → respond.
- **Web is minimal; the API is complete.** The web app shows what users need, as usable as it can
  be — nothing more. The API (and the CLI and MCP on it) provides the whole spec: a capability is
  never cut from the API because the web app has no screen for it. Add a screen only when users
  need it. For what this means for access, see [`permissions.md`](./permissions.md).
- **One API, one path.** Spantail's own API — the one its clients (web, CLI, SDK, MCP) call — is
  `/api/v2`. Endpoints whose shape an outside specification decides sit outside it at fixed,
  unversioned paths, because a new API version must never force every device, GitHub App,
  OAuth app, or MCP client to be reconfigured: authentication (`/api/auth`), OpenTelemetry
  ingest (`/api/otlp`), the GitHub App (`/api/github`), MCP (`/mcp`), and the share pages people
  open (`/share`). `v2.0.0` replaced main's V1 API (`/api/v1`) instead of extending it; every
  `/api/v1` path answers `410 gone`. See [`releasing.md`](./releasing.md) for how `v2.0.0` is
  released.
- **`/api/v2` grows by addition.** From `v2.0.0` on, endpoints and fields may be added but never
  removed or repurposed; a breaking change ships as `/api/v3` alongside. This is what lets the CLI
  ship on its own release track: an older CLI keeps working against a newer server. Only the
  reverse can break, since the API rejects request fields it does not know, so the CLI declares
  the oldest server it is tested against (`MIN_SERVER_VERSION` in `packages/cli/src/version.ts`)
  and warns when it meets an older one. Raise it in the same change that starts depending on
  something newer.
- **Single source of truth for types.** Zod schemas in `core` define entities and
  request/response shapes. Validate at the API boundary with them. Never redeclare these types.
- **Data access** goes through query functions in `db` (`apps/web/src/db`). No inline SQL or ad-hoc Drizzle
  calls in route handlers. Create one Drizzle instance per request and pass it down.
- **SPA data flow.** Server state only via TanStack Query + the typed API client — never raw
  `fetch`. UI state stays local; do not add a global state library. shadcn/ui components live in
  `src/client/components/ui` (generated; avoid hand-editing beyond theming).
- **App shell.** The root layout is based on the shadcn/ui Sidebar block `sidebar-07` (collapses
  to icons). The sidebar is workspace-scoped only: workspace switcher at the top, workspace
  navigation, and a single Settings cog pinned at the bottom that opens Settings.
  Settings (`/settings`) is a full-screen takeover, a sibling shell to `/reports` and `/messages`:
  its rail replaces the workspace navigation (title + Close back to the workspace) and groups every
  page — Account (profile, sign-in, GitHub account, agents, devices & apps), Workspace (general,
  projects, members, GitHub repositories), and Instance (users, email & sign-in, GitHub App, OAuth
  apps — instance admin only — and report templates, instance-scoped and gated to instance admins
  and users with the template-author capability), with About pinned at the rail's foot and public
  — each a deep-linkable flat child route (`/settings/<page>`). The Workspace pages carry a middle
  workspaces column that picks the workspace they edit (settings-local, defaulting to the active
  workspace), so admins can manage any workspace without switching the app.
  User-scoped surfaces — Agent activity, reports, and the user menu (account, logout) — live in
  the header's top-right corner, never in the sidebar. **Agent activity** is a per-user page that
  spans workspaces (Other included), a sibling shell to `/reports` with a way back to the
  workspace; its details are decided when it is developed. New screens render inside this shell.
- **Dates and time.** Timezone is a per-user concept (`user.timezone`, null → UTC); workspaces and
  projects have none. A date and a timestamp are independent: `work_entries.entryDate` (SQL
  `entry_date`) is a local date string (`YYYY-MM-DD`) in the author's timezone, frozen at write; all
  timestamps are UTC instants; durations are integer minutes. Daily aggregation groups by the
  stored `entryDate` (no timezone needed). AI agent sessions (`agent_sessions`) store only timestamps (no `entryDate`) —
  their calendar day is derived from `startedAt` in the viewer's timezone at read time. Reports
  resolve relative ranges and the generation date in the running user's timezone.
- **Date/time display goes through the shared formatters** in `apps/web/src/core/datetime-format.ts`
  (`formatDay`, `formatDateRange`, `formatTimestamp`, `formatInstantDate`) — don't hand-format a date
  with `Date#toLocaleDateString`/`toLocaleString` in a component (formatting a *number* with
  `Number#toLocaleString`, and library-internal date rendering like the shadcn calendar, are fine).
  Pass `i18n.language` as the locale and the
  viewer's today (`useToday()`) as `now`. Policy: work and report dates — ones a user reasons about
  by day (entry dates, a report's period, a report's list date) — carry a weekday via `formatDay`;
  ranges (`formatDateRange`) and account/metadata timestamps — created/expiry/last-used, shown with a
  clock via `formatTimestamp` or as a bare day via `formatInstantDate` — do not. The year is shown
  only when the date is outside the viewer's current year (`year: "auto"`).
  Clock times (`formatClock`) are 24-hour in both locales; durations (`formatDuration`) stay
  locale-independent Latin `h`/`m`. Reports use the same core formatters via the Liquid `format_date`
  filter, whose optional argument (`'year'`/`'no-year'`) lets a template author force the year on or
  off; the shipped default templates pass `'year'`. The CLI prints raw ISO dates (a scripting surface).
- **Permissions.** Every query is scoped by workspace membership. Cross-workspace report filters
  must be validated against the union of the user's workspaces. See
  [`permissions.md`](./permissions.md) for the full role × resource access model (the
  canonical reference), and [`data-model.md`](./data-model.md) for the entities and how
  they relate. See [`security.md`](./security.md) for the Spantail-specific security threat
  model (untrusted ingest, sensitive captured content, capability-URL sharing, secure self-hosting
  defaults) and the invariants that protect it.
- **Docs stay in sync.** When you change the data model (`db` schema or `core`
  entities) or the permissions model, update the matching reference — `docs/data-model.md`
  or `docs/permissions.md` — in the same change, so the docs never drift from the code.
- **Report templates are instance-scoped formats.** A template is a presentation format,
  independent of any workspace, project, user, or period — a report freely combines any template
  with any scope and date range at run time. Templates are ordinary `report_templates` rows; there
  are no code-defined builtins. The starter catalog (Daily, Weekly, Monthly, from `#templates`)
  is seeded once at instance bootstrap — when the first user, the instance admin, signs up — in that
  request's `Accept-Language`, so reports are always composable; Daily is the instance default, and
  each starter carries a `defaultDateRange` that only pre-fills the compose dialog. The insert is
  idempotent (fixed ids + `onConflictDoNothing`). An instance later emptied of templates is not
  re-seeded; the first template created on it is promoted to default instead. Managing templates
  requires instance admin or the template-author capability (`user.canManageTemplates`), not a
  workspace role.
- **Report templates are user input.** LiquidJS rendering must keep the safety settings
  (own-property access only, strict filters, parse/render/memory limits, file tags disabled).
  Rendered Markdown must be displayed without raw-HTML passthrough.

## Conventions

- TypeScript strict mode everywhere. No `any` without a comment justifying it.
- Conventional Commits (`feat:`, `fix:`, `refactor:`, ...).
- Sign off every commit with `git commit -s` (`--signoff`, not the GPG `-S`), certifying the
  [`DCO`](../DCO). CI fails a PR carrying any unsigned commit; see
  [`CONTRIBUTING.md`](../CONTRIBUTING.md) for the why and how to fix a missing trailer.
- Versioning and the release runbook live in [`releasing.md`](./releasing.md) (SemVer,
  `vX.Y.Z` tags → GitHub Releases). The documentation site has its own repository and lifecycle.
- YAGNI: prefer the simplest implementation; do not add dependencies, abstractions, or config
  options that current features don't need. DRY across web and CLI — if both need the same logic, it
  belongs in `core` or `sdk`.
- Errors: API returns structured JSON errors (`{ error: { code, message } }`) with proper HTTP
  status; no stack traces in responses.
- Secrets only via `wrangler secret` / `.dev.vars` (gitignored). Never commit credentials;
  `wrangler.jsonc` may contain only non-secret IDs.

## Testing

- Unit tests colocated as `*.test.ts`; integration tests for routes run in the Workers pool
  (`@cloudflare/vitest-pool-workers`) against local D1.
- The report engine must keep golden tests: filters + fixture entries → expected Markdown.
- For manual checks in a browser, the `run-demo` skill
  ([`.claude/skills/run-demo/SKILL.md`](../.claude/skills/run-demo/SKILL.md)) is a convenient
  (optional) way to seed demo data and drive the app.

## Definition of done

`pnpm typecheck && pnpm lint && pnpm test && pnpm quality` pass; migrations generated if
schema changed; UI strings exist in `en` and `ja`; docs updated when public behavior changes
(the documentation site in a pull request to [`spantail/docs`](https://github.com/spantail/docs)).
