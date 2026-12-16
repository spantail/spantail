# `demo` dataset (English)

A coherent, English-language demo world for local development and demos. Load it
with `pnpm db:seed demo` (it is also the default: `pnpm db:seed`). See
[`packages/db/seed/README.md`](../../packages/db/seed/README.md) for the seeding
commands and how datasets are loaded.

The seed YAML lives in [`db/seed/`](./db/seed). It is **declarative data only**;
the activity (work entries, reports, deliveries, shares, agent telemetry) is
derived at run time by the generator in `packages/db/seed`, relative to the
current date, so reruns are reproducible.

## Sign-in

Each user has its own password, printed by `pnpm db:seed` when it finishes.

| Email | Role |
| --- | --- |
| `alice@northwind.example` | instance admin |
| `bilal@northwind.example` | template author |
| `carol@northwind.example` | member |
| `daichi@northwind.example` | member |
| `erin@northwind.example` | member |
| `frank@initech.example` | member |

## The world

**Northwind Software** is a fictional software consultancy (the instance owner,
internal workspace) staffing engineers onto client workspaces:

- **Northwind Software** — internal. Owner: **Alice**; all five
  team members belong.
- **Acme Robotics** — client. Lead: **Bilal**; staffed:
  Bilal, Erin, Carol.
- **Globex Media** — client. Lead: **Carol**; staffed:
  Carol, Bilal, Erin.
- **Meridian Logistics** — client. Lead: **Daichi**; staffed:
  Daichi, Alice (daily liaison).
- **Initech** — client, run solo by **Frank**. No Northwind
  member belongs here, so it surfaces for Alice only through the instance-admin
  bypass: she can see it in the workspace switcher and reach its Settings, but
  the workspace-scoped sidebar stays blank (she is not a member).

The internal owner's role anchors the shape: Alice keeps a daily internal line
**and** a daily client line, and the two engineers shared across Acme and Globex
file a combined cross-workspace daily report (see below).

Each person's days follow their own `timezone` in `users.yaml`: `Asia/Tokyo` for
the Northwind team, `America/New_York` for Frank.

## What they work on

`tasks.yaml` gives each person a list of tasks per project. A task is one story,
and every screen that shows the work reads from it: the work entries (`work`),
its issue and pull requests (`issue`, `pulls`), the branch, and the titles of the
agent sessions run for it (`asks`). The generator spreads a person's tasks over
the days they worked on the project, filling up with the common `phases` (tests,
review, trial, rollout, …), so a description never repeats. The last task of a
list is still in progress, with its issue and pull request open; the earlier ones
are closed and merged. A list too short for its days fails with the task to
extend.

## Work patterns

`work-patterns.yaml` allocates each member's typical day. Each line is a project,
the typical minutes spent on it on a day it is worked, and how often it is worked
(`cadence`):

- `daily` — every working day (the member's main engagement)
- `often` — most days (a regular secondary engagement)
- `weekly` — about once a week (light internal work)
- `occasional` — a few days a month (cross-client help)

A line's `entries` splits a worked day's minutes into that many entries (or a
`[min, max]` range picked per day), so Alice logs 4–5 short and long entries a
day, Bilal and Carol 3–4, Daichi and Erin 2–3, and Frank 1–2 half- or full-day
blocks. Entries cover the weekdays of the last 61 days, so last month is always
there in full. The generator jitters the minutes per day and takes the
occasional day off (never on the last two weekdays), so totals land around ~8h
but rise and fall.

A line's `routine` adds what a weekday brings besides the current task: planning
on Monday, one-on-ones, reviews. Members listed under `clocked` (Alice) log start
and end times, back to back from 09:00; everyone else logs durations only. Today's
work is logged too, but nothing carries a time later than now.

## Reports

- **Daily reports.** Each weekday a member files a per-workspace daily report
  sent to that workspace's manager. Bilal and Erin, shared across Acme + Globex,
  instead file a single **cross-workspace daily report** spanning both. A
  cross-workspace report mixes those workspaces' entries, so it is delivered only
  to people who are members of *every* listed workspace (the same rule the app's
  "Send to" picker enforces) — Bilal's reaches Carol + Erin; Erin's reaches Bilal
  + Carol.
- **Weekly reports.** On Friday each workspace's manager reports their own week to
  the other members, with a note on what was finished and what is in progress.
- **Monthly reports.** At month end each member files a per-workspace monthly
  report sent to the manager — and, for client workspaces, published as a share
  link. Monthly reports stay per-workspace, so a client share never carries
  another client's data.
- All of them list the member's agent activity alongside the entries: the
  sessions their agents ran on the report's workspaces in its period, as a report
  generated in the app does.
- Entries are in the order the app lists them: oldest day first, within a day by
  when the work ended.
- The messages sent along, the notes, and the comments and reactions recipients
  leave are in `messages.yaml`. Yesterday's reports are still unread.

`report-routes.yaml` declares only the sender and the workspaces a combined
report spans (first is the anchor for language); recipients are derived
from membership, never widened. Loading fails if a route's sender isn't a member
of every listed workspace, or if no eligible recipient exists.

## Agents, bots and devices

`work-patterns.yaml` also lists each member's signed-in `devices`, the `agents`
they run (one per AI provider account) and their `bots`:

| Member | Agents | Bots | Devices |
| --- | --- | --- | --- |
| Alice | Claude Code; a second seat from Meridian, renamed "Claude Code (Meridian)"; Codex; Claude Code - API for Northwind's CI | `northwind-bot` and `meridian-bot`, one per workspace Alice manages | two machines and the `northwind-ci` environment token |
| Bilal | Claude Code; Globex's seat, shown by its default name "Claude Code 2"; Claude Code - API on Acme's Bedrock key; Codex; Claude Code - Unknown (hooks only, Bilal's first two weeks) | `docs-bot`, `triage-bot` (issues) and `review-bot` (pull requests), by role across Bilal's workspaces | a laptop, and an old laptop revoked two weeks in |
| Carol | Claude Code only | — | one machine |
| Daichi | Codex only | — | one machine |
| Erin, Frank | — | — | — |

Sessions land on the member's projects through the repository links (a bot's
by naming its project), and name that day's issues and pull requests. Some of
Alice's (a dotfiles repository) and Bilal's (the unlinked `acme/firmware` repository)
land in Other. The CI token's sessions carry no title, branch or bot, as
OpenTelemetry-only activity does.

## GitHub

Every project except Initech's two and Northwind's Research has a linked
repository (`repo` in `projects.yaml`). The tasks' issues and pull requests are
seeded with kind, title and state, so the project's GitHub tab shows them without
GitHub. About half of the entries on a task name one or two of them.

`instance.yaml` also registers a GitHub App, so its settings page shows one. Its
keys are placeholders and it is installed nowhere: the app never calls GitHub
with it.

## OAuth apps

`instance.yaml` lists the apps under Settings → OAuth apps and who approved them
(Settings → Devices & apps): a server app, a script, and an MCP client. None has a
secret or a token, so none can sign in.

## Designed for pagination and blank states

The dataset is sized so at least one instance of every busy screen overflows a
page (the SPA paginates at 50 rows). Signing in as **Alice** is the quickest way
to see them all:

| Screen | Driving data | Why it overflows |
| --- | --- | --- |
| Home | Alice's work entries in Northwind | 4–5 entries a day |
| Project detail | Northwind's Platform Core | two daily contributors |
| Reports | Alice's own reports | daily entries in two workspaces |
| Messages | Alice's inbox | every teammate's daily internal report |

Two agents' session lists sit on the page boundary over the last four weeks:
Daichi's Codex holds exactly 50 sessions (one page) and Carol's Claude Code 51
(one more). Blank states: Erin's and Frank's Agent activity (no agents),
Initech's GitHub tab (no repository), Frank's Messages (nothing sent to them),
and Northwind's Research project (no entries).

## Bulk-import verification data

`pnpm generate-import demo` writes `import/work-entries.jsonl` (gitignored):
three years of weekday entries for the first workspace (Northwind), in the
format `spantail entries import` consumes. Use it to exercise the batch-import
path end to end:

```sh
pnpm generate-import demo
spantail entries import examples/demo/import/work-entries.jsonl --workspace northwind
```

The generated lines carry no `externalId`, so re-importing the file duplicates
entries — that is the documented plain-insert behavior. Add `externalId` fields
to a hand-made file to see idempotent re-imports instead.

## Product tour

[`scenarios/product-tour.js`](./scenarios/product-tour.js) plays a tour of the
app for a screen recording, in under two minutes: Alice looks over the day's work
by people and agents, logs one more entry, turns the day into a report, sends it,
and answers a teammate's. It moves a cursor and shows one line of text per scene.

1. With the dev server stopped, seed the dataset afresh
   (`pnpm db:reset && pnpm db:seed demo`), then start `pnpm dev`. The tour writes
   an entry, a report and a comment, so seed again before every take.
2. In the Orca browser, sign in as Alice with the app in English, open the
   Northwind Software workspace, and make the page 1280×720.
3. Start recording the screen, then run:

```sh
orca eval --expression "$(cat examples/demo/scenarios/product-tour.js)"
```

The command returns at once and the tour plays on in the page. If a scene cannot
go on, the line on screen says which and why. Nothing in the script depends on the
date, so there is nothing to edit before a take.

## R2 assets

[`r2/`](./r2) mirrors the uploads bucket 1:1 — an avatar per user
(`avatars/<userId>`), a logo per workspace (`workspaces/<id>/logo`) and an icon
per project (`projects/<id>/icon`), extensionless and WebP, named by the seed's deterministic ids. It holds **only**
bucket objects (no docs), so a single sync reproduces the bucket:

```sh
aws s3 sync examples/demo/r2 s3://<bucket> --content-type image/webp
```

`pnpm db:seed` uploads them to the local bucket automatically. The artwork is
original and fictional. Swap any file for another 256px square WebP with no code
change; remove one and the app shows its own fallback. See
[`packages/db/seed/README.md`](../../packages/db/seed/README.md#r2-assets) for
the full remote-seeding flow.

## Files

`db/seed/` holds one YAML per concern: `users`, `workspaces`, `members`,
`projects`, `tasks`, `work-patterns`, `report-routes`, `messages`, and `instance`
(feature toggles — all enabled in this dataset — the GitHub App and OAuth apps). Each is validated
against `packages/db/seed/schema.ts` on load.
