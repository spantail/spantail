---
title: Editing templates
description: Write a report template, with the data and filters you can use in it.
---

After this page you can change what a report says, or write a template of your own.

Open **Settings → Report templates**, and choose a template or **New template**.

![The template editor: the name and description, then the body with Insert
data.](../../../assets/admin/template-editor.png)

- **Name** and **Description** — shown to people when they choose a template.
- **Body** — what the report says. Write it in Markdown, and put in the report's data with `{{ }}`. **Insert
  data** adds a piece of data or a filter at the cursor, so you don't have to remember names.
- **When a report is made** — what a new report [starts with](#what-a-new-report-starts-with).

The easiest way to start is to **Duplicate** a template close to what you want and change the copy. To check
the result, make a [report](/guides/reports/) with it. The rest of this page is the reference.

## The template language

Spantail renders templates with [LiquidJS](https://liquidjs.com/), so the standard Liquid
[tags](https://liquidjs.com/tags/overview.html) and [filters](https://liquidjs.com/filters/overview.html)
are available: `{{ output }}` and `{% tag %}`; `assign`, `capture`, `if` / `elsif` / `else`,
`unless`, `case` / `when`, `for` (with `limit`, `offset`, `reversed`, `break`, `continue`),
`increment`, `comment`, `raw`; the `==`, `!=`, `>`, `<`, `and`, `or`, `contains` operators; and
string/number/array filters such as `upcase`, `size`, `first`, `join`, `map`, `where`, `sort`,
`uniq`, `slice`, `truncate`, `replace`, `plus`, `round`, and `default`.

Some things work differently from plain Liquid:

- **A name that does not exist shows nothing.** `{{ totls }}` does not fail, so check for typing mistakes when
  something is missing. A filter that does not exist is an error.
- **HTML does not work.** Headings, bold, lists, tables, and `[text](url)` links do. Raw HTML and
  `<https://…>` links do not.
- **`include`, `render`, `layout`, and `block` are not available.** A template can't use other files.
- **Very long loops and very large output are stopped**, and the report is not made.

## Variables

These are the variables in scope in a template body.

| Variable | Type | Description |
|---|---|---|
| `report.name` | string | The report's name. |
| `report.note` | string \| null | The report's note, or `null`. |
| `user.name` | string | The name of the person making the report. |
| `period.from` | string | Range start, `YYYY-MM-DD`. |
| `period.to` | string | Range end, `YYYY-MM-DD`. |
| `period.preset` | string \| null | `today`, `yesterday`, `this_week`, `last_week`, `this_month`, `last_month`, or `null` for a custom range. |
| `period.label` | string | A compact label for the range (e.g. `2026-06` for a month). |
| `timezone` | string | The IANA timezone the report is rendered in. |
| `locale` | string | The locale (`en` / `ja`) driving date formatting. |
| `generated_at` | string | ISO 8601 instant the report was generated. |
| `generated_date` | string | The generation date `YYYY-MM-DD` in the report timezone. Used as the year reference for `format_date`. |
| `workspaces` | array | Workspaces in scope: `{ id, slug, name }`. |
| `projects` | array | Projects in scope: `{ id, slug, name, workspace_id }`. |
| `users` | array | Users in scope: `{ id, name }`. |
| `entries` | array | The work entries — see [the entry object](#the-entry-object). |
| `agent_sessions` | array | The agent activity, one item per session — see [the agent session object](#the-agent-session-object). |
| `groups` | object | Work entries pre-grouped — see [Groups](#groups). |
| `agent_groups` | object | Agent activity pre-grouped — see [Groups of agent activity](#groups-of-agent-activity). |
| `totals` | object | Rollup totals — see [Totals](#totals). |

### The entry object

Entries run oldest day first. Within a day, entries with a time come first, by when the work ended,
earliest first: the end time, or the start time plus the duration for an entry with a start only.
Entries with neither time follow. Ties go to the entry created first. A group's `entries` keep this
order.

Each item in `entries` (and in a group's `entries`):

| Field | Type | Description |
|---|---|---|
| `id` | string | Entry id. |
| `workspace_id` | string | Owning workspace id. |
| `workspace_name` | string | Workspace name. |
| `project_id` | string | Project id, or `""` when the entry has no project. |
| `project_name` | string | Project name, or `"(no project)"`. |
| `user_id` | string | Author id. |
| `user_name` | string | Author name. |
| `entry_date` | string | Local date `YYYY-MM-DD` in the author's timezone. |
| `duration_minutes` | number | Minutes worked. |
| `description` | string | The entry's title. |
| `note` | string \| null | Note, or `null`. |
| `tags` | string[] | Tags on the entry. |

### The agent session object

Each item in `agent_sessions` (and in an agent group's `sessions`). A report has the sessions that started in
its period, in its workspaces, projects, and users. Activity in **Other** is never in a report, and a report's
tags do not narrow agent activity.

| Field | Type | Description |
|---|---|---|
| `id` | string | Session id. |
| `workspace_id` / `workspace_name` | string | The session's workspace. |
| `project_id` / `project_name` | string | Project, or `""` / `"(no project)"`. |
| `user_id` / `user_name` | string | Whose agent it was. |
| `agent_id` / `agent_name` | string | The agent. A session whose agent is not known is under `Claude Code - Unknown` or the like. |
| `product` | string | The AI tool, such as `claude_code`. |
| `bot_name` | string \| null | The bot's name, or `null` when it was not a bot. |
| `title` | string \| null | The session's title, or `null`. |
| `date` | string | The day it started, `YYYY-MM-DD`, in the report's timezone. |
| `started_at` / `ended_at` | string \| null | ISO 8601 instants. `ended_at` is `null` when not known. |
| `agent_time_minutes` | number \| null | [Agent time](/guides/glossary/), in minutes. |
| `agent_time_ms` | number \| null | The same in milliseconds, for adding up exactly. |
| `input_tokens` / `output_tokens` | number \| null | Input and output tokens. |
| `cache_read_tokens` / `cache_creation_tokens` | number \| null | Cache tokens. |
| `models` | string[] | The models used. |
| `refs` | string[] | The GitHub issues and pull requests it worked on. |

Agent time and tokens are `null` when the agent did not report them. That means "not known", not 0.

### Groups

`groups` has the work entries grouped three ways. Each is an array, sorted by name, or by date for `by_date`:
`groups.by_date`, `groups.by_project`, and `groups.by_user`. Each group has:

| Field | Type | Description |
|---|---|---|
| `key` | string | The date, project id, or user id. |
| `name` | string | The project's or user's name. `by_date` has none — use `key`. |
| `entries` | array | The [entries](#the-entry-object) in this group. |
| `total_minutes` | number | Sum of the group's durations. |

### Groups of agent activity

`agent_groups` has the sessions grouped five ways: `by_agent`, `by_date`, `by_project`, `by_user`, and `by_bot`
(only sessions of bots). Each group has:

| Field | Type | Description |
|---|---|---|
| `key` / `name` | string | What it is grouped by, and the name to show. |
| `sessions` | array | The [sessions](#the-agent-session-object) in this group. |
| `session_count` | number | Number of sessions. |
| `agent_time_minutes` | number \| null | Agent time, added up over the sessions that reported it. |
| `unknown_agent_time_count` | number | Number of sessions that did not report agent time. |
| `tokens_by_agent` | array | Tokens per agent: `{ agent_id, agent_name, product, session_count, input_tokens, output_tokens, unknown_tokens_count }`. |

A `by_agent` group also has `product`, `input_tokens`, `output_tokens`, and `unknown_tokens_count` itself.

Tokens are counted per agent and never added up across agents, so the other groups have them only in
`tokens_by_agent`. This lists each agent with its sessions and tokens, and shows nothing when there is no
agent activity:

```liquid
{% if agent_groups.by_agent.size > 0 %}
## Agent activity

{% for agent in agent_groups.by_agent -%}
- {{ agent.name }}: {{ agent.session_count }} sessions, {{ agent.output_tokens | default: "unknown" }} output tokens
{% endfor %}
{% endif %}
```

### Totals

| Field | Type | Description |
|---|---|---|
| `totals.minutes` | number | Total minutes of work entries. |
| `totals.hours` | number | The same in hours (2 decimals). |
| `totals.entries` | number | Number of work entries. |
| `totals.agents.sessions` | number | Number of agent sessions. |
| `totals.agents.agent_time_minutes` | number \| null | Agent time, over the sessions that reported it. |
| `totals.agents.unknown_agent_time_count` | number | Number of sessions that did not report agent time. |
| `totals.agents.unknown_tokens_count` | number | Number of sessions that did not report tokens. |

Agents' work is not part of `totals.minutes`, `totals.hours`, or `totals.entries`.

## Custom filters

Alongside the standard Liquid filters, Spantail registers four:

### `format_date`

Formats a `YYYY-MM-DD` string (ISO timestamps reduce to their date part) as a localized date with
a weekday, in the report's language: `{{ period.from | format_date }}` → `Mon, Jun 1`
(`6月1日(月)` in Japanese). Non-date input passes through unchanged.

By default the year appears only when the date falls outside the report's generation year, so a
report about the current year stays uncluttered. An argument overrides this:

- `{{ date | format_date }}` — weekday and month/day; the year shows only for other years.
- `{{ date | format_date: 'year' }}` — always show the year (`Mon, Jun 1, 2026`).
- `{{ date | format_date: 'no-year' }}` — never show the year.

The starter templates pass `'year'`, so their period and generation lines always carry the year.
Clock times are never shown by `format_date`.

### `format_duration`

Formats a number of minutes as `1h 30m` (locale-independent): `{{ totals.minutes | format_duration }}`.

### `sum`

Adds up numbers, or a numeric property across a list of objects:

```liquid
{{ entries | sum: "duration_minutes" | format_duration }}
```

### `group_by`

Groups a list of objects by a property, returning `{ key, items }` groups — for a grouping the
built-in `groups` / `agent_groups` don't have:

```liquid
{% assign by_ws = entries | group_by: "workspace_name" %}
{% for g in by_ws %}## {{ g.key }}
{% for e in g.items %}- {{ e.description }}
{% endfor %}{% endfor %}
```

## What a new report starts with

Under **When a report is made**, a template can fill in the form for a new report. The person making the report
can change all of it.

- **Report name** and **Note** — text, with data in `{{ }}`. The report has no content yet at that point, so
  only `user`, `workspaces`, `projects`, `users`, and `period` are useful here. `{{ period.label }}` gives a short
  name for the period, such as `2026-06`.
- **Period** — Today, Yesterday, This week, Last week, This month, or Last month. **Not set (today)** starts with
  today.
