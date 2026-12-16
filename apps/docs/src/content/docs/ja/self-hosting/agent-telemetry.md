---
title: CI・ボット・収集基盤から送る
description: CI やサーバー、自分たちの OpenTelemetry の収集基盤など、サインインできない場所からエージェント活動を送る。
---

このページを読むと、`spantail signin` を使えない場所からも、エージェント活動を Spantail に送れるようになります。CI、サーバーやボット、組織で動かしている OpenTelemetry の収集基盤が対象です。個人のパソコンなら、[サインイン](/ja/guides/capturing-agents/)するだけで済みます。

## トークンを選ぶ

活動は必ず誰かのトークンで送られ、その人の活動として記録されます。誰のものでもない活動は記録しません。

- **環境用トークン** — CI など、誰もサインインしない場所で使います。**設定 → 端末とアプリ**で自分で発行します。手順は[下](#1-環境用トークンを発行する)にあります。
- **共有サーバー**は個人のパソコンと同じ扱いです。サインインした人の活動になります。

## GitHub Actions の Claude Code

CI で動く Claude Code（[`anthropics/claude-code-action`](https://github.com/anthropics/claude-code-action) や、ワークフローのステップで実行する `claude -p`）の活動も、**自分の**活動として Spantail に送れます。CI のランナーではサインインできないため、代わりに**環境用トークン**を発行してシークレットに保存し、Claude Code がそのトークンで OpenTelemetry 経由で活動を送ります。

CI では **OpenTelemetry だけ**で記録します。[Claude プラグイン](/ja/guides/tools/claude-plugin/) は CI には設定せず、そのフックを CI で動かすことは想定していません。

### 1. 環境用トークンを発行する

1. Spantail の**設定 → 端末とアプリ**を開き、**トークンを追加**を選びます。
2. 置き場所が分かるラベル（たとえば `GitHub Actions: my-repo`）を付け、有効期間を 30 日・ 90 日（既定）・365 日・無期限から選びます。
3. トークンをコピーします。表示されるのはこのときだけです。

このトークンは活動を送ることしかできず（何も読み取れません）、送った活動は自分の活動になります。置く場所ごとに 1 つずつ発行すると、ほかに影響を与えずに 1 つだけ失効させられます。

### 2. シークレットに保存する

GitHub リポジトリの **Settings → Secrets and variables → Actions** を開き、リポジトリのシークレット（たとえば `SPANTAIL_INGEST_TOKEN`）を追加して、値にトークンを入れます。

### 3. ワークフローでテレメトリを有効にする

Claude Code のテレメトリ用の環境変数を設定し、シークレットから読んだトークンを静的な `Authorization` ヘッダーにします。`<your-instance>` は Spantail のアドレスに置き換えます。

`claude-code-action` では、`settings` 入力で渡します。

```yaml
- uses: anthropics/claude-code-action@v1
  with:
    anthropic_api_key: ${{ secrets.ANTHROPIC_API_KEY }}
    settings: |
      {
        "env": {
          "CLAUDE_CODE_ENABLE_TELEMETRY": "1",
          "OTEL_LOGS_EXPORTER": "otlp",
          "OTEL_METRICS_EXPORTER": "otlp",
          "OTEL_EXPORTER_OTLP_PROTOCOL": "http/json",
          "OTEL_EXPORTER_OTLP_ENDPOINT": "https://<your-instance>/api/otlp",
          "OTEL_EXPORTER_OTLP_HEADERS": "Authorization=Bearer ${{ secrets.SPANTAIL_INGEST_TOKEN }}",
          "OTEL_METRICS_INCLUDE_REPOSITORY": "true",
          "OTEL_METRIC_EXPORT_INTERVAL": "10000"
        }
      }
```

`claude -p` を自分で実行する場合は、ステップに設定します。

```yaml
- run: claude -p "Fix the failing test"
  env:
    ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
    CLAUDE_CODE_ENABLE_TELEMETRY: "1"
    OTEL_LOGS_EXPORTER: otlp
    OTEL_METRICS_EXPORTER: otlp
    OTEL_EXPORTER_OTLP_PROTOCOL: http/json
    OTEL_EXPORTER_OTLP_ENDPOINT: https://<your-instance>/api/otlp
    OTEL_EXPORTER_OTLP_HEADERS: Authorization=Bearer ${{ secrets.SPANTAIL_INGEST_TOKEN }}
    OTEL_METRICS_INCLUDE_REPOSITORY: "true"
    OTEL_METRIC_EXPORT_INTERVAL: "10000"
```

- Spantail が受け付けるのは**ログとメトリクス**です。`OTEL_TRACES_EXPORTER` は設定しません。
- `OTEL_METRICS_INCLUDE_REPOSITORY` でリポジトリの URL が加わり、セッションの記録先が決まります。
- `OTEL_METRIC_EXPORT_INTERVAL` は、メトリクスの送信間隔を既定の 60 秒から短くします。Claude Code は終了時に残りを送ろうとしますが、CI のジョブは短く、Claude Code が終了する前に止められたランナーでは、送られていない分が失われます。

### 記録されるもの

実行ごとに、自分のセッションとして記録されます。内容は[記録されるもの](/ja/guides/capturing-agents/#記録されるもの)と同じで、モデルごと・種類ごとのトークン、稼働時間、開始と終了、リポジトリです。

- **エージェント**は、Claude Code が使うアカウントで決まります。API キー（`ANTHROPIC_API_KEY`）なら **Claude Code - API** のエージェントに、サブスクリプションでのサインインならそのシートのエージェントに入ります。
- **記録先**は[いつもの決まり](/ja/guides/capturing-agents/#セッションの行き先)どおりです。ワークスペースの管理者がプロジェクトに紐付けたリポジトリなら、そのワークスペースのメンバーである限り、そのプロジェクトに入ります。それ以外は**その他**に入ります。
- **CI では記録されないもの**（フックが無いため）: タイトル、ブランチ、ボット名、明示の記録先。Spantail に届かなかった間の活動も、ジョブの終了とともにランナーのトランスクリプトが消えるため、あとから補われません。

### 失効と後片付け

トークンは**設定 → 端末とアプリ**の**環境用トークン**に、有効期限付きで並びます。使わなくなったときや漏れたおそれがあるときは、その「⋯」メニューで失効させるとすぐに止まります。リポジトリのシークレットも削除してください。同じメニューの「このトークンのセッションを削除…」で、そのトークンが送った記録を、どのワークスペースのものもその他のものも削除できます。期限が切れる前に新しいトークンを発行し、シークレットを差し替えます。

## ボット

**ボット**（Orca のボットのように、自分から動くエージェント）は自分のものです。その活動は自分のエージェント活動の一部で、自分の取り込み用トークンで送られ、どのワークスペースにも属しません。ボットは、セッションを報告するときに名乗る名前で見分けます。[セッション取り込み API](/ja/api/agent-session-ingest/)（プラグインのフックも使うエンドポイント）の `botName` です。ボットが動かしたセッションには、エージェントの隣にボットの名前が表示され、そのセッションを見られる人全員に見えます。

- **活動の行き先**は、ほかのセッションと同じ決まりで決まります。リポジトリの外で動くボットや、特定の場所に入れたいボットは、同じ報告で行き先（`workspaceId` と、任意で `projectId`）を指定します。指定がなければリポジトリで決まり、どれにも当たらなければその他に入ります。
- **ボットに名前を付ける**には、サインインしたマシンで Claude Code や Codex を動かすときの環境変数に `SPANTAIL_BOT_NAME` を設定します。
- **ボットの名前はフックでしか届きません。** OpenTelemetry だけで届く活動（たとえば [CI](#github-actions-の-claude-code)）はボットを名乗れず、ボットなしの自分の活動として表示されます。
- **ボットを止める**には、そのボットが使うトークンを失効させます。ボットの名前は変更できません。別の名前を名乗ったボットは、その名前で表示されます。

## OpenTelemetry を手で設定する

サインインすると、これらの設定は自動で書き込まれます。自分で設定する場合（たとえばサインイン用のクライアントを実行できないマシン）は、Claude Code の**ユーザー設定**（`~/.claude/settings.json`）の `env` に追加します。リポジトリの設定に書いても Claude Code は無視します。

```json
{
  "env": {
    "CLAUDE_CODE_ENABLE_TELEMETRY": "1",
    "OTEL_LOGS_EXPORTER": "otlp",
    "OTEL_METRICS_EXPORTER": "otlp",
    "OTEL_EXPORTER_OTLP_PROTOCOL": "http/json",
    "OTEL_EXPORTER_OTLP_ENDPOINT": "https://<your-instance>/api/otlp",
    "OTEL_EXPORTER_OTLP_HEADERS": "Authorization=Bearer <取り込み用トークン>",
    "OTEL_METRICS_INCLUDE_REPOSITORY": "true"
  }
}
```

- トークンは**取り込み用トークン**で、マシンでサインインして受け取ります（`curl` で行う方法は API リファレンスの[マシンでのサインイン](/ja/api/connect/)を参照）。この方法では設定ファイルに平文で残るので、そのファイルを共有するものに含めないでください。
- Spantail が受け取るのは**ログとメトリクス**で、形式は JSON（`http/json`）か protobuf（`http/protobuf`）、gzip 圧縮にも対応します。トレースは受け取らないので、`OTEL_TRACES_EXPORTER` は設定しないでください。
- `OTEL_METRICS_INCLUDE_REPOSITORY` はリポジトリの URL を付けます。Claude Code は既定では付けません。

### Codex

Codex では、Codex の**ユーザー設定**（`~/.codex` の `config.toml`。`$CODEX_HOME` を設定していればその中）に `[otel]` を追加します。リポジトリ側の設定に書いても Codex は無視します。Codex には、`/v1/logs` まで含めたログの送り先を書きます。

```toml
[otel]
exporter = { otlp-http = { endpoint = "https://<your-instance>/api/otlp/v1/logs", protocol = "json", headers = { "authorization" = "Bearer <取り込み用トークン>" } } }
```

Spantail が受け取る Codex の信号は**ログ**だけです。トレースとメトリクスのエクスポーターはほかに向けるか、止めたままにしてください。Claude Code と同じく、この方法ではトークンがファイルに平文で残ります。

### 自分たちの収集側から分けて送る

組織で既に OpenTelemetry Collector を使って Claude Code のテレメトリを集めている場合は、各マシンを変えるのではなく、Collector に Spantail を 2 つ目の送り先として加えます。たとえば `otlphttp` エクスポーターを使います。

```yaml
exporters:
  otlphttp/spantail:
    endpoint: https://<your-instance>/api/otlp
    headers:
      Authorization: Bearer ${env:SPANTAIL_INGEST_TOKEN}
service:
  pipelines:
    logs:
      exporters: [otlphttp/spantail] # 既存のエクスポーターと並べる
    metrics:
      exporters: [otlphttp/spantail]
```

メトリクスは Claude Code が送るとおり**デルタ**のまま転送してください。累積に変換したメトリクスの稼働時間は無視します。

誰のセッションかを決めるのはトークンで、テレメトリの中身ではありません。1 人の活動はその人のトークンで送ってください。複数人が使う Collector では、Spantail への送り先を人ごとに分ける必要があります。
