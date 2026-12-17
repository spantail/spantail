# Report templates

A report template is an instance-scoped **presentation format**: Markdown with
[LiquidJS](https://liquidjs.com/) tags, rendered against a report's data at run time. A template
carries no workspace, project, user, or period — a report freely combines any template with any
scope and date range when it is created.

The **starter templates** (from `#templates`, `apps/web/src/templates`) are seeded once at instance
bootstrap, when the first user — the instance admin — signs up, in that admin's language, so reports
can always be composed. Beyond that, instance admins and
[template authors](./permissions.md#roles) author their own under **Settings → Report
templates**. The samples below are starting points — copy one in and adapt it.

> Period is **not** a template attribute. The date range (today, this week, last month, a custom
> span) is chosen per report at run time; the same template renders any period.

## Available data

The render context exposes:

| Variable | Description |
|---|---|
| `report.name` | The report's title. |
| `report.note` | Free-form Markdown note (truth-test it: `{% if report.note %}`). |
| `period.from`, `period.to` | The resolved date range (`YYYY-MM-DD`). |
| `generated_date` | When the report was rendered. |
| `totals.minutes`, `totals.entries` | Total logged minutes and entry count. |
| `groups.by_project` | Entries grouped by project; each group has `name`, `total_minutes`, `entries`. |
| `groups.by_date` | Entries grouped by day; each group has `key`, `total_minutes`, `entries`. |
| `groups.by_user` | Entries grouped by member; each group has `name`, `total_minutes`, `entries`. |
| `entries` | Every entry, ungrouped. |
| `entry.description`, `entry.note`, `entry.entry_date`, `entry.duration_minutes`, `entry.user_name`, `entry.workspace_name`, `entry.project_name`, `entry.tags` | Per-entry fields. |
| `agent_sessions` | The agent sessions in the report's workspaces (never Other), started in the period, narrowed to its projects and members like entries. Each has `agent_id`, `agent_name`, `product`, `bot_name`, `workspace_name`, `project_name`, `user_name`, `title`, `date` (the local day it started on), `started_at`, `ended_at`, `agent_time_ms` and `agent_time_minutes` (groups and totals add the milliseconds up, then round once), `input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_creation_tokens` (summed over its models), `models`, and `refs`. |
| `agent_groups.by_agent` | Sessions grouped per agent, by name. Each group has `name`, `product`, `sessions`, `session_count`, `input_tokens`, `output_tokens`, `agent_time_minutes` (each summed over the sessions that reported it, `nil` when none did), and `unknown_tokens_count` / `unknown_agent_time_count` (how many sessions did not). |
| `agent_groups.by_date`, `agent_groups.by_project`, `agent_groups.by_user`, `agent_groups.by_bot` | Sessions grouped by day (oldest first), project, member, or bot (a bot is its user and the name it claimed; sessions without a bot are left out). Each group has `key`, `name`, `sessions`, `session_count`, `agent_time_minutes`, `unknown_agent_time_count`, and `tokens_by_agent` — one entry per agent with `agent_name`, `product`, `session_count`, `input_tokens`, `output_tokens`, and `unknown_tokens_count`. |
| `totals.agents` | `sessions` (how many), `agent_time_minutes` (summed over the sessions that reported it), `unknown_agent_time_count`, and `unknown_tokens_count`. There is no token total. |

Entries run oldest day first. Within a day, entries with a time come first, by when the work ended
(the end time, or the start plus the duration), earliest first; entries with no time follow. Each
group's `entries` keep this order.

Agent-activity notes: a quantity an agent did not report is `nil`, never `0` — a session's tokens
or agent time, and a group's when no session in it reported them; the `unknown_*_count` fields say
how many sessions did not. Tokens are per agent: no field adds them up across agents, so a group on
any key other than the agent carries them only in `tokens_by_agent`. Agent time is a time, so it
is added up across agents. A session not yet tied to an agent goes under its product's unknown
agent ("Claude Code - Unknown"). Sessions carry no tags, so a report's tag filter never narrows
them. Guard the section with `{% if agent_groups.by_agent.size > 0 %}` so it renders only when
there is agent activity. Saved and sent reports keep the content they were rendered with.

Filters: `format_duration` (minutes to `1h 30m`), `format_date` (a localized date;
`'year'` or `'no-year'` forces the year on or off), `sum`, and `group_by`, plus the standard safe
LiquidJS filters (`size`, `join`, …). For safety, raw-HTML passthrough, file/include tags, and
prototype access are disabled.

## Samples

### Daily — entries grouped by project (English)

```liquid
# {{ report.name }}

**Period:** {{ period.from }}{% if period.to != period.from %} – {{ period.to }}{% endif %} · **Total:** {{ totals.minutes | format_duration }} ({{ totals.entries }} entries)

{% if totals.entries == 0 -%}
_No work entries in this period._

{% else -%}
{% for group in groups.by_project -%}
## {{ group.name }} — {{ group.total_minutes | format_duration }}

{% for entry in group.entries -%}
- {{ entry.description }} ({{ entry.duration_minutes | format_duration }}, {{ entry.user_name }}{% if entry.tags.size > 0 %}, tags: {{ entry.tags | join: ", " }}{% endif %})
{% endfor %}
{% endfor -%}
{% endif -%}
{% if report.note -%}
## Notes

{{ report.note }}

{% endif -%}
---

_Generated {{ generated_date }}_
```

### Weekly — entries by day with a per-project summary (English)

```liquid
# {{ report.name }}

**Period:** {{ period.from }} – {{ period.to }} · **Total:** {{ totals.minutes | format_duration }} ({{ totals.entries }} entries)

{% if totals.entries == 0 -%}
_No work entries in this period._

{% else -%}
{% for day in groups.by_date -%}
## {{ day.key }} — {{ day.total_minutes | format_duration }}

{% for entry in day.entries -%}
- **{{ entry.project_name }}** {{ entry.description }} ({{ entry.duration_minutes | format_duration }}, {{ entry.user_name }})
{% endfor %}
{% endfor -%}
## By project

{% for group in groups.by_project -%}
- {{ group.name }} — {{ group.total_minutes | format_duration }}
{% endfor %}
{% endif -%}
---

_Generated {{ generated_date }}_
```

### Monthly — per-project and per-member totals as tables (English)

```liquid
# {{ report.name }}

**Period:** {{ period.from }} – {{ period.to }} · **Total:** {{ totals.minutes | format_duration }} ({{ totals.entries }} entries)

{% if totals.entries == 0 -%}
_No work entries in this period._

{% else -%}
## By project

| Project | Entries | Total |
| --- | --- | --- |
{% for group in groups.by_project -%}
| {{ group.name }} | {{ group.entries | size }} | {{ group.total_minutes | format_duration }} |
{% endfor %}
## By member

| Member | Entries | Total |
| --- | --- | --- |
{% for group in groups.by_user -%}
| {{ group.name }} | {{ group.entries | size }} | {{ group.total_minutes | format_duration }} |
{% endfor %}
{% endif -%}
---

_Generated {{ generated_date }}_
```

### 日報 — プロジェクト別（日本語）

```liquid
# {{ report.name }}

**期間:** {{ period.from }}{% if period.to != period.from %} – {{ period.to }}{% endif %} · **合計:** {{ totals.minutes | format_duration }}（{{ totals.entries }}件）

{% if totals.entries == 0 -%}
_この期間の稼働記録はありません。_

{% else -%}
{% for group in groups.by_project -%}
## {{ group.name }} — {{ group.total_minutes | format_duration }}

{% for entry in group.entries -%}
- {{ entry.description }}（{{ entry.duration_minutes | format_duration }}、{{ entry.user_name }}{% if entry.tags.size > 0 %}、タグ: {{ entry.tags | join: ", " }}{% endif %}）
{% endfor %}
{% endfor -%}
{% endif -%}
{% if report.note -%}
## 備考

{{ report.note }}

{% endif -%}
---

_生成日時 {{ generated_date }}_
```

### 月報 — プロジェクト別・メンバー別の集計（日本語）

```liquid
# {{ report.name }}

**期間:** {{ period.from }} – {{ period.to }} · **合計:** {{ totals.minutes | format_duration }}（{{ totals.entries }}件）

{% if totals.entries == 0 -%}
_この期間の稼働記録はありません。_

{% else -%}
## プロジェクト別

| プロジェクト | 件数 | 合計 |
| --- | --- | --- |
{% for group in groups.by_project -%}
| {{ group.name }} | {{ group.entries | size }} | {{ group.total_minutes | format_duration }} |
{% endfor %}
## メンバー別

| メンバー | 件数 | 合計 |
| --- | --- | --- |
{% for group in groups.by_user -%}
| {{ group.name }} | {{ group.entries | size }} | {{ group.total_minutes | format_duration }} |
{% endfor %}
{% endif -%}
---

_生成日時 {{ generated_date }}_
```
