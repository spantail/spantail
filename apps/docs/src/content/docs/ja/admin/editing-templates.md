---
title: テンプレートの編集
description: レポートテンプレートの書き方と、使えるデータ・フィルタ。
---

レポートの内容を変えたり、自分のテンプレートを書いたりできます。

**設定 → レポートテンプレート**を開き、テンプレートを選ぶか、**新規テンプレート**を選びます。

![テンプレートの編集画面。名前と説明、その下に本文と「データを差し込む」。](../../../../assets/admin/template-editor.ja.png)

- **名前**と**説明** — テンプレートを選ぶ人に見えます。
- **本文** — レポートの内容です。Markdown で書き、`{{ }}` でレポートのデータを差し込みます。**データを差し込む**を使うと、データやフィルタをカーソルの位置に入れられるので、名前を覚えなくて済みます。
- **作成時の初期内容** — 新しいレポートに[最初から入る内容](#新しいレポートの初期内容)です。

作りたいものに近いテンプレートを**複製**して、書き換えるのが簡単です。仕上がりは、そのテンプレートで[レポート](/ja/guides/reports/)を作って確かめます。ここから先は、書くときに引くための一覧です。

## テンプレート言語

Spantail はテンプレートを [LiquidJS](https://liquidjs.com/) でレンダリングするため、標準の Liquid [タグ](https://liquidjs.com/tags/overview.html)と[フィルタ](https://liquidjs.com/filters/overview.html)が使えます。`{{ output }}` と `{% tag %}`、`assign`・`capture`・`if` / `elsif` / `else`・`unless`・ `case` / `when`・`for`（`limit`・`offset`・`reversed`・`break`・`continue` 付き）・`increment`・ `comment`・`raw`、`==`・`!=`・`>`・`<`・`and`・`or`・`contains` などの演算子、`upcase`・`size`・ `first`・`join`・`map`・`where`・`sort`・`uniq`・`slice`・`truncate`・`replace`・`plus`・`round`・ `default` などの文字列/数値/配列フィルタです。

ふつうの Liquid と違うところは次のとおりです。

- **存在しない名前を書くと、何も出ません。** `{{ totls }}` と書いてもエラーにはならないので、出るはずのものが出ないときは綴りを確かめてください。存在しないフィルタはエラーになります。
- **HTML は使えません。** 見出し・太字・リスト・表・`[text](url)` のリンクは使えます。HTML タグと `<https://…>` の形のリンクは使えません。
- **`include`・`render`・`layout`・`block` は使えません。** ほかのファイルは読み込めません。
- **長すぎる繰り返しや大きすぎる出力は止まり**、レポートは作られません。

## 変数

テンプレート本文で使える変数です。

| 変数 | 型 | 説明 |
|---|---|---|
| `report.name` | string | レポート名。 |
| `report.note` | string \| null | レポートのノート、無ければ `null`。 |
| `user.name` | string | レポートを作る人の名前。 |
| `period.from` | string | 期間の開始 `YYYY-MM-DD`。 |
| `period.to` | string | 期間の終了 `YYYY-MM-DD`。 |
| `period.preset` | string \| null | `today`・`yesterday`・`this_week`・`last_week`・`this_month`・`last_month`、日付を指定した期間は `null`。 |
| `period.label` | string | 期間の短い名前（1 か月なら `2026-06`）。 |
| `timezone` | string | レポートのタイムゾーン（IANA 名）。 |
| `locale` | string | 日付の表示に使う言語（`en` / `ja`）。 |
| `generated_at` | string | 作成した時刻（ISO 8601）。 |
| `generated_date` | string | 作成した日 `YYYY-MM-DD`（レポートのタイムゾーン）。`format_date` が年を出すかどうかの基準です。 |
| `workspaces` | array | 対象のワークスペース: `{ id, slug, name }`。 |
| `projects` | array | 対象のプロジェクト: `{ id, slug, name, workspace_id }`。 |
| `users` | array | 対象のユーザー: `{ id, name }`。 |
| `entries` | array | 作業記録 — [エントリオブジェクト](#エントリオブジェクト)を参照。 |
| `agent_sessions` | array | エージェント活動。1 つの要素が 1 セッション — [エージェントセッションオブジェクト](#エージェントセッションオブジェクト)を参照。 |
| `groups` | object | まとめた作業記録 — [グループ](#グループ)を参照。 |
| `agent_groups` | object | まとめたエージェント活動 — [エージェント活動のグループ](#エージェント活動のグループ)を参照。 |
| `totals` | object | 集計値 — [合計](#合計)を参照。 |

### エントリオブジェクト

作業記録は日付の古い順に並びます。同じ日の中では、時刻のある記録が先に、作業の終わった時刻の早い順に
並びます。終わった時刻は終了時刻、開始時刻だけの記録では開始時刻に作業時間を足した時刻です。どちらの
時刻もない記録はその後に続きます。同順位は作成の早い順です。グループの `entries` も同じ順です。

`entries`（およびグループの `entries`）の各要素です。

| フィールド | 型 | 説明 |
|---|---|---|
| `id` | string | 作業記録の id。 |
| `workspace_id` | string | 所属ワークスペース id。 |
| `workspace_name` | string | ワークスペース名。 |
| `project_id` | string | プロジェクト id。プロジェクトが無い場合は `""`。 |
| `project_name` | string | プロジェクト名、または `"(no project)"`。 |
| `user_id` | string | 作成者 id。 |
| `user_name` | string | 作成者名。 |
| `entry_date` | string | 作業した日 `YYYY-MM-DD`（本人のタイムゾーン）。 |
| `duration_minutes` | number | 作業時間（分）。 |
| `description` | string | 作業記録のタイトル。 |
| `note` | string \| null | ノート、無ければ `null`。 |
| `tags` | string[] | 作業記録のタグ。 |

### エージェントセッションオブジェクト

`agent_sessions`（およびエージェント活動のグループの `sessions`）の各要素です。レポートの期間に始まり、レポートのワークスペース・プロジェクト・メンバーに当てはまるセッションが入ります。**その他**の活動は入りません。レポートをタグで絞り込んでも、エージェント活動は絞り込まれません。

| フィールド | 型 | 説明 |
|---|---|---|
| `id` | string | セッション id。 |
| `workspace_id` / `workspace_name` | string | セッションのワークスペース。 |
| `project_id` / `project_name` | string | プロジェクト、または `""` / `"(no project)"`。 |
| `user_id` / `user_name` | string | エージェントの持ち主。 |
| `agent_id` / `agent_name` | string | エージェント。わからないセッションは `Claude Code - Unknown` のような名前になります。 |
| `product` | string | AI 製品。`claude_code` など。 |
| `bot_name` | string \| null | ボットの名前。ボットでなければ `null`。 |
| `title` | string \| null | セッションのタイトル、無ければ `null`。 |
| `date` | string | 始まった日 `YYYY-MM-DD`（レポートのタイムゾーン）。 |
| `started_at` / `ended_at` | string \| null | ISO 8601 の時刻。`ended_at` はわからなければ `null`。 |
| `agent_time_minutes` | number \| null | [稼働時間](/ja/guides/glossary/)（分）。 |
| `agent_time_ms` | number \| null | 同じ値のミリ秒。正確に合計したいときに使います。 |
| `input_tokens` / `output_tokens` | number \| null | 入力・出力トークン。 |
| `cache_read_tokens` / `cache_creation_tokens` | number \| null | キャッシュのトークン。 |
| `models` | string[] | 使ったモデル。 |
| `refs` | string[] | 取り組んだ GitHub の Issue・PR。 |

稼働時間とトークンは、エージェントが報告していなければ `null` です。0 ではなく「わからない」という意味です。

### グループ

`groups` は、作業記録を 3 通りにまとめたものです（`groups.by_date`・`groups.by_project`・`groups.by_user`）。それぞれ配列で、名前順（`by_date` は日付順）に並びます。各グループは次を持ちます。

| フィールド | 型 | 説明 |
|---|---|---|
| `key` | string | 日付・プロジェクト id・ユーザー id。 |
| `name` | string | プロジェクトやユーザーの名前。`by_date` には無いので `key` を使います。 |
| `entries` | array | このグループの[作業記録](#エントリオブジェクト)。 |
| `total_minutes` | number | 作業時間の合計（分）。 |

### エージェント活動のグループ

`agent_groups` は、セッションを 5 通りにまとめたものです（`by_agent`・`by_date`・`by_project`・`by_user`・`by_bot`）。`by_bot` にはボットのセッションだけが入ります。各グループは次を持ちます。

| フィールド | 型 | 説明 |
|---|---|---|
| `key` / `name` | string | まとめる単位と、表示する名前。 |
| `sessions` | array | このグループの[セッション](#エージェントセッションオブジェクト)。 |
| `session_count` | number | セッション数。 |
| `agent_time_minutes` | number \| null | 報告のあったセッションの稼働時間の合計。 |
| `unknown_agent_time_count` | number | 稼働時間の報告がなかったセッションの数。 |
| `tokens_by_agent` | array | エージェントごとのトークン: `{ agent_id, agent_name, product, session_count, input_tokens, output_tokens, unknown_tokens_count }`。 |

`by_agent` のグループは、`product`・`input_tokens`・`output_tokens`・`unknown_tokens_count` も直接持ちます。

トークンはエージェントごとに数え、エージェントをまたいで合計しません。そのため、ほかのグループでは `tokens_by_agent` にだけ入っています。次の例は、エージェントごとにセッション数とトークンを並べます。エージェント活動がなければ何も出ません。

```liquid
{% if agent_groups.by_agent.size > 0 %}
## エージェント活動

{% for agent in agent_groups.by_agent -%}
- {{ agent.name }}: {{ agent.session_count }} セッション、出力 {{ agent.output_tokens | default: "不明" }} トークン
{% endfor %}
{% endif %}
```

### 合計

| フィールド | 型 | 説明 |
|---|---|---|
| `totals.minutes` | number | 作業記録の合計時間（分）。 |
| `totals.hours` | number | 同じ値を時間で（小数 2 桁）。 |
| `totals.entries` | number | 作業記録の件数。 |
| `totals.agents.sessions` | number | エージェントのセッション数。 |
| `totals.agents.agent_time_minutes` | number \| null | 報告のあったセッションの稼働時間の合計。 |
| `totals.agents.unknown_agent_time_count` | number | 稼働時間の報告がなかったセッションの数。 |
| `totals.agents.unknown_tokens_count` | number | トークンの報告がなかったセッションの数。 |

`totals.minutes`・`totals.hours`・`totals.entries` に、エージェントの作業は含まれません。

## カスタムフィルタ

標準の Liquid のフィルタに加えて、次の 4 つが使えます。

### `format_date`

`YYYY-MM-DD` の文字列を、レポートの言語の曜日付きの日付にします。時刻が付いていれば日付の部分だけを使います。`{{ period.from | format_date }}` → `6月1日(月)`（英語では `Mon, Jun 1`）。日付でないものは、そのまま出ます。

年は、レポートを作った年と違うときだけ付きます。引数で変えられます。

- `{{ date | format_date }}` — 曜日と月日。年は他の年のときだけ表示。
- `{{ date | format_date: 'year' }}` — 常に年を表示（`2026年6月1日(月)`）。
- `{{ date | format_date: 'no-year' }}` — 年を表示しない。

最初からあるテンプレートは `'year'` を指定しているので、期間と作成日にはいつも年が付きます。

### `format_duration`

分を `1h 30m` の形にします（どの言語でも同じです）。例: `{{ totals.minutes | format_duration }}`

### `sum`

数値、または一覧の中の数値の項目を合計します。

```liquid
{{ entries | sum: "duration_minutes" | format_duration }}
```

### `group_by`

一覧を項目ごとにまとめ、`{ key, items }` のグループにします。`groups` と `agent_groups` にない分け方をしたいときに使います。

```liquid
{% assign by_ws = entries | group_by: "workspace_name" %}
{% for g in by_ws %}## {{ g.key }}
{% for e in g.items %}- {{ e.description }}
{% endfor %}{% endfor %}
```

## 新しいレポートの初期内容

**作成時の初期内容**では、新しいレポートの入力欄に最初から入れておく内容を決めます。レポートを作る人は、どれも変えられます。

- **レポート名**・**ノート** — 文章で書き、`{{ }}` でデータを差し込みます。この時点ではレポートの中身がまだないので、使えるのは `user`・`workspaces`・`projects`・`users`・`period` です。`{{ period.label }}` で、`2026-06` のような短い期間の名前が入ります。
- **期間** — 今日・昨日・今週・先週・今月・先月から選びます。**指定しない（今日になります）** なら今日です。
