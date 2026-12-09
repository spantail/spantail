-- The starter templates' agent-activity section moves to the V2 report fields
-- (agent_groups.by_agent: one line per agent, tokens per agent, unknown kept
-- apart). A starter an admin has not edited is updated in place; an edited one
-- is left as it is. Each starter was seeded in one locale, so at most one of
-- each pair matches.
UPDATE `report_templates` SET `body` = '# {{ report.name }}

**Date:** {{ period.from | format_date: ''year'' }}{% if period.to != period.from %} – {{ period.to | format_date: ''year'' }}{% endif %} · **Total:** {{ totals.minutes | format_duration }} ({{ totals.entries }} entries)

{% if totals.entries == 0 -%}
_No work entries in this period._

{% else -%}
{% for entry in entries -%}
- **{{ entry.workspace_name }} / {{ entry.project_name }}** — {{ entry.description }} ({{ entry.duration_minutes | format_duration }}, {{ entry.user_name }}){% if entry.note %}
  - {{ entry.note }}{% endif %}
{% endfor %}
{% endif -%}
{% if agent_groups.by_agent.size > 0 -%}
## Agent activity

{% for group in agent_groups.by_agent -%}
- {{ group.name }} — {% if group.input_tokens == nil %}tokens unknown{% else %}input {{ group.input_tokens }} / output {{ group.output_tokens }} tokens{% if group.unknown_tokens_count > 0 %} (some unknown){% endif %}{% endif %} · agent time {% if group.agent_time_minutes == nil %}unknown{% else %}{{ group.agent_time_minutes | format_duration }}{% if group.unknown_agent_time_count > 0 %} (some unknown){% endif %}{% endif %}
{% endfor %}
{% endif -%}
{% if report.note -%}
## Notes

{{ report.note }}

{% endif -%}
---

_Generated {{ generated_date | format_date: ''year'' }}_
', `updated_at` = cast(unixepoch('subsecond') * 1000 as integer) WHERE `id` = 'daily' AND `body` = '# {{ report.name }}

**Date:** {{ period.from | format_date: ''year'' }}{% if period.to != period.from %} – {{ period.to | format_date: ''year'' }}{% endif %} · **Total:** {{ totals.minutes | format_duration }} ({{ totals.entries }} entries)

{% if totals.entries == 0 -%}
_No work entries in this period._

{% else -%}
{% for entry in entries -%}
- **{{ entry.workspace_name }} / {{ entry.project_name }}** — {{ entry.description }} ({{ entry.duration_minutes | format_duration }}, {{ entry.user_name }}){% if entry.note %}
  - {{ entry.note }}{% endif %}
{% endfor %}
{% endif -%}
{% if totals.agents.sessions > 0 -%}
## Agent activity

{{ totals.agents.sessions }} sessions · {{ totals.agents.minutes | format_duration }} · {{ totals.agents.tokens }} tokens

{% for group in agent_groups.by_agent -%}
- {{ group.name }} — {{ group.session_count }} sessions, {{ group.total_minutes | format_duration }}, {{ group.total_tokens }} tokens
{% endfor %}
{% endif -%}
{% if report.note -%}
## Notes

{{ report.note }}

{% endif -%}
---

_Generated {{ generated_date | format_date: ''year'' }}_
';
--> statement-breakpoint
UPDATE `report_templates` SET `body` = '# {{ report.name }}

**日付:** {{ period.from | format_date: ''year'' }}{% if period.to != period.from %} – {{ period.to | format_date: ''year'' }}{% endif %} · **合計:** {{ totals.minutes | format_duration }}（{{ totals.entries }}件）

{% if totals.entries == 0 -%}
_この期間の稼働記録はありません。_

{% else -%}
{% for entry in entries -%}
- **{{ entry.workspace_name }} / {{ entry.project_name }}** — {{ entry.description }}（{{ entry.duration_minutes | format_duration }}、{{ entry.user_name }}）{% if entry.note %}
  - {{ entry.note }}{% endif %}
{% endfor %}
{% endif -%}
{% if agent_groups.by_agent.size > 0 -%}
## エージェント活動

{% for group in agent_groups.by_agent -%}
- {{ group.name }} — {% if group.input_tokens == nil %}トークン不明{% else %}入力 {{ group.input_tokens }} / 出力 {{ group.output_tokens }} トークン{% if group.unknown_tokens_count > 0 %}（一部不明）{% endif %}{% endif %} · 稼働時間 {% if group.agent_time_minutes == nil %}不明{% else %}{{ group.agent_time_minutes | format_duration }}{% if group.unknown_agent_time_count > 0 %}（一部不明）{% endif %}{% endif %}
{% endfor %}
{% endif -%}
{% if report.note -%}
## 備考

{{ report.note }}

{% endif -%}
---

_生成日時 {{ generated_date | format_date: ''year'' }}_
', `updated_at` = cast(unixepoch('subsecond') * 1000 as integer) WHERE `id` = 'daily' AND `body` = '# {{ report.name }}

**日付:** {{ period.from | format_date: ''year'' }}{% if period.to != period.from %} – {{ period.to | format_date: ''year'' }}{% endif %} · **合計:** {{ totals.minutes | format_duration }}（{{ totals.entries }}件）

{% if totals.entries == 0 -%}
_この期間の稼働記録はありません。_

{% else -%}
{% for entry in entries -%}
- **{{ entry.workspace_name }} / {{ entry.project_name }}** — {{ entry.description }}（{{ entry.duration_minutes | format_duration }}、{{ entry.user_name }}）{% if entry.note %}
  - {{ entry.note }}{% endif %}
{% endfor %}
{% endif -%}
{% if totals.agents.sessions > 0 -%}
## エージェント稼働

{{ totals.agents.sessions }}セッション · {{ totals.agents.minutes | format_duration }} · {{ totals.agents.tokens }}トークン

{% for group in agent_groups.by_agent -%}
- {{ group.name }} — {{ group.session_count }}セッション、{{ group.total_minutes | format_duration }}、{{ group.total_tokens }}トークン
{% endfor %}
{% endif -%}
{% if report.note -%}
## 備考

{{ report.note }}

{% endif -%}
---

_生成日時 {{ generated_date | format_date: ''year'' }}_
';
--> statement-breakpoint
UPDATE `report_templates` SET `body` = '# {{ report.name }}

**Period:** {{ period.from | format_date: ''year'' }}{% if period.to != period.from %} – {{ period.to | format_date: ''year'' }}{% endif %} · **Total:** {{ totals.minutes | format_duration }} ({{ totals.entries }} entries)

{% if totals.entries == 0 -%}
_No work entries in this period._

{% else -%}
{% for group in groups.by_project -%}
## {{ group.name }} — {{ group.total_minutes | format_duration }}

{% for entry in group.entries -%}
- {{ entry.entry_date | format_date: ''no-year'' }} — {{ entry.description }} ({{ entry.duration_minutes | format_duration }}, {{ entry.user_name }})
{% endfor %}
{% endfor -%}
{% endif -%}
{% if agent_groups.by_agent.size > 0 -%}
## Agent activity

{% for group in agent_groups.by_agent -%}
- {{ group.name }} — {% if group.input_tokens == nil %}tokens unknown{% else %}input {{ group.input_tokens }} / output {{ group.output_tokens }} tokens{% if group.unknown_tokens_count > 0 %} (some unknown){% endif %}{% endif %} · agent time {% if group.agent_time_minutes == nil %}unknown{% else %}{{ group.agent_time_minutes | format_duration }}{% if group.unknown_agent_time_count > 0 %} (some unknown){% endif %}{% endif %}
{% endfor %}
{% endif -%}
{% if report.note -%}
## Notes

{{ report.note }}

{% endif -%}
---

_Generated {{ generated_date | format_date: ''year'' }}_
', `updated_at` = cast(unixepoch('subsecond') * 1000 as integer) WHERE `id` = 'weekly' AND `body` = '# {{ report.name }}

**Period:** {{ period.from | format_date: ''year'' }}{% if period.to != period.from %} – {{ period.to | format_date: ''year'' }}{% endif %} · **Total:** {{ totals.minutes | format_duration }} ({{ totals.entries }} entries)

{% if totals.entries == 0 -%}
_No work entries in this period._

{% else -%}
{% for group in groups.by_project -%}
## {{ group.name }} — {{ group.total_minutes | format_duration }}

{% for entry in group.entries -%}
- {{ entry.entry_date | format_date: ''no-year'' }} — {{ entry.description }} ({{ entry.duration_minutes | format_duration }}, {{ entry.user_name }})
{% endfor %}
{% endfor -%}
{% endif -%}
{% if totals.agents.sessions > 0 -%}
## Agent activity

{{ totals.agents.sessions }} sessions · {{ totals.agents.minutes | format_duration }} · {{ totals.agents.tokens }} tokens

{% for group in agent_groups.by_agent -%}
- {{ group.name }} — {{ group.session_count }} sessions, {{ group.total_minutes | format_duration }}, {{ group.total_tokens }} tokens
{% endfor %}
{% endif -%}
{% if report.note -%}
## Notes

{{ report.note }}

{% endif -%}
---

_Generated {{ generated_date | format_date: ''year'' }}_
';
--> statement-breakpoint
UPDATE `report_templates` SET `body` = '# {{ report.name }}

**期間:** {{ period.from | format_date: ''year'' }}{% if period.to != period.from %} – {{ period.to | format_date: ''year'' }}{% endif %} · **合計:** {{ totals.minutes | format_duration }}（{{ totals.entries }}件）

{% if totals.entries == 0 -%}
_この期間の稼働記録はありません。_

{% else -%}
{% for group in groups.by_project -%}
## {{ group.name }} — {{ group.total_minutes | format_duration }}

{% for entry in group.entries -%}
- {{ entry.entry_date | format_date: ''no-year'' }} — {{ entry.description }}（{{ entry.duration_minutes | format_duration }}、{{ entry.user_name }}）
{% endfor %}
{% endfor -%}
{% endif -%}
{% if agent_groups.by_agent.size > 0 -%}
## エージェント活動

{% for group in agent_groups.by_agent -%}
- {{ group.name }} — {% if group.input_tokens == nil %}トークン不明{% else %}入力 {{ group.input_tokens }} / 出力 {{ group.output_tokens }} トークン{% if group.unknown_tokens_count > 0 %}（一部不明）{% endif %}{% endif %} · 稼働時間 {% if group.agent_time_minutes == nil %}不明{% else %}{{ group.agent_time_minutes | format_duration }}{% if group.unknown_agent_time_count > 0 %}（一部不明）{% endif %}{% endif %}
{% endfor %}
{% endif -%}
{% if report.note -%}
## 備考

{{ report.note }}

{% endif -%}
---

_生成日時 {{ generated_date | format_date: ''year'' }}_
', `updated_at` = cast(unixepoch('subsecond') * 1000 as integer) WHERE `id` = 'weekly' AND `body` = '# {{ report.name }}

**期間:** {{ period.from | format_date: ''year'' }}{% if period.to != period.from %} – {{ period.to | format_date: ''year'' }}{% endif %} · **合計:** {{ totals.minutes | format_duration }}（{{ totals.entries }}件）

{% if totals.entries == 0 -%}
_この期間の稼働記録はありません。_

{% else -%}
{% for group in groups.by_project -%}
## {{ group.name }} — {{ group.total_minutes | format_duration }}

{% for entry in group.entries -%}
- {{ entry.entry_date | format_date: ''no-year'' }} — {{ entry.description }}（{{ entry.duration_minutes | format_duration }}、{{ entry.user_name }}）
{% endfor %}
{% endfor -%}
{% endif -%}
{% if totals.agents.sessions > 0 -%}
## エージェント稼働

{{ totals.agents.sessions }}セッション · {{ totals.agents.minutes | format_duration }} · {{ totals.agents.tokens }}トークン

{% for group in agent_groups.by_agent -%}
- {{ group.name }} — {{ group.session_count }}セッション、{{ group.total_minutes | format_duration }}、{{ group.total_tokens }}トークン
{% endfor %}
{% endif -%}
{% if report.note -%}
## 備考

{{ report.note }}

{% endif -%}
---

_生成日時 {{ generated_date | format_date: ''year'' }}_
';
--> statement-breakpoint
UPDATE `report_templates` SET `body` = '# {{ report.name }}

**Period:** {{ period.from | format_date: ''year'' }}{% if period.to != period.from %} – {{ period.to | format_date: ''year'' }}{% endif %} · **Total:** {{ totals.minutes | format_duration }} ({{ totals.entries }} entries)

{% if totals.entries == 0 -%}
_No work entries in this period._

{% else -%}
## Summary

{% for group in groups.by_project -%}
- {{ group.name }} — {{ group.total_minutes | format_duration }}
{% endfor %}
## Work log

{% for group in groups.by_project -%}
### {{ group.name }}

{% for entry in group.entries -%}
- {{ entry.entry_date | format_date: ''no-year'' }} — {{ entry.description }} ({{ entry.duration_minutes | format_duration }})
{% endfor %}
{% endfor -%}
{% endif -%}
{% if agent_groups.by_agent.size > 0 -%}
## Agent activity

{% for group in agent_groups.by_agent -%}
- {{ group.name }} — {% if group.input_tokens == nil %}tokens unknown{% else %}input {{ group.input_tokens }} / output {{ group.output_tokens }} tokens{% if group.unknown_tokens_count > 0 %} (some unknown){% endif %}{% endif %} · agent time {% if group.agent_time_minutes == nil %}unknown{% else %}{{ group.agent_time_minutes | format_duration }}{% if group.unknown_agent_time_count > 0 %} (some unknown){% endif %}{% endif %}
{% endfor %}
{% endif -%}
{% if report.note -%}
## Notes

{{ report.note }}

{% endif -%}
---

_Generated {{ generated_date | format_date: ''year'' }}_
', `updated_at` = cast(unixepoch('subsecond') * 1000 as integer) WHERE `id` = 'monthly' AND `body` = '# {{ report.name }}

**Period:** {{ period.from | format_date: ''year'' }}{% if period.to != period.from %} – {{ period.to | format_date: ''year'' }}{% endif %} · **Total:** {{ totals.minutes | format_duration }} ({{ totals.entries }} entries)

{% if totals.entries == 0 -%}
_No work entries in this period._

{% else -%}
## Summary

{% for group in groups.by_project -%}
- {{ group.name }} — {{ group.total_minutes | format_duration }}
{% endfor %}
## Work log

{% for group in groups.by_project -%}
### {{ group.name }}

{% for entry in group.entries -%}
- {{ entry.entry_date | format_date: ''no-year'' }} — {{ entry.description }} ({{ entry.duration_minutes | format_duration }})
{% endfor %}
{% endfor -%}
{% endif -%}
{% if totals.agents.sessions > 0 -%}
## Agent activity

{{ totals.agents.sessions }} sessions · {{ totals.agents.minutes | format_duration }} · {{ totals.agents.tokens }} tokens

{% endif -%}
{% if report.note -%}
## Notes

{{ report.note }}

{% endif -%}
---

_Generated {{ generated_date | format_date: ''year'' }}_
';
--> statement-breakpoint
UPDATE `report_templates` SET `body` = '# {{ report.name }}

**期間:** {{ period.from | format_date: ''year'' }}{% if period.to != period.from %} – {{ period.to | format_date: ''year'' }}{% endif %} · **合計:** {{ totals.minutes | format_duration }}（{{ totals.entries }}件）

{% if totals.entries == 0 -%}
_この期間の稼働記録はありません。_

{% else -%}
## 概要

{% for group in groups.by_project -%}
- {{ group.name }} — {{ group.total_minutes | format_duration }}
{% endfor %}
## 作業明細

{% for group in groups.by_project -%}
### {{ group.name }}

{% for entry in group.entries -%}
- {{ entry.entry_date | format_date: ''no-year'' }} — {{ entry.description }}（{{ entry.duration_minutes | format_duration }}）
{% endfor %}
{% endfor -%}
{% endif -%}
{% if agent_groups.by_agent.size > 0 -%}
## エージェント活動

{% for group in agent_groups.by_agent -%}
- {{ group.name }} — {% if group.input_tokens == nil %}トークン不明{% else %}入力 {{ group.input_tokens }} / 出力 {{ group.output_tokens }} トークン{% if group.unknown_tokens_count > 0 %}（一部不明）{% endif %}{% endif %} · 稼働時間 {% if group.agent_time_minutes == nil %}不明{% else %}{{ group.agent_time_minutes | format_duration }}{% if group.unknown_agent_time_count > 0 %}（一部不明）{% endif %}{% endif %}
{% endfor %}
{% endif -%}
{% if report.note -%}
## 備考

{{ report.note }}

{% endif -%}
---

_生成日時 {{ generated_date | format_date: ''year'' }}_
', `updated_at` = cast(unixepoch('subsecond') * 1000 as integer) WHERE `id` = 'monthly' AND `body` = '# {{ report.name }}

**期間:** {{ period.from | format_date: ''year'' }}{% if period.to != period.from %} – {{ period.to | format_date: ''year'' }}{% endif %} · **合計:** {{ totals.minutes | format_duration }}（{{ totals.entries }}件）

{% if totals.entries == 0 -%}
_この期間の稼働記録はありません。_

{% else -%}
## 概要

{% for group in groups.by_project -%}
- {{ group.name }} — {{ group.total_minutes | format_duration }}
{% endfor %}
## 作業明細

{% for group in groups.by_project -%}
### {{ group.name }}

{% for entry in group.entries -%}
- {{ entry.entry_date | format_date: ''no-year'' }} — {{ entry.description }}（{{ entry.duration_minutes | format_duration }}）
{% endfor %}
{% endfor -%}
{% endif -%}
{% if totals.agents.sessions > 0 -%}
## エージェント稼働

{{ totals.agents.sessions }}セッション · {{ totals.agents.minutes | format_duration }} · {{ totals.agents.tokens }}トークン

{% endif -%}
{% if report.note -%}
## 備考

{{ report.note }}

{% endif -%}
---

_生成日時 {{ generated_date | format_date: ''year'' }}_
';
