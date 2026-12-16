---
title: CI でエージェント活動を記録する
description: 環境用トークンを使い、GitHub Actions の Claude Code の活動を Spantail に送ります。
---

CI で動く Claude Code（[`anthropics/claude-code-action`](https://github.com/anthropics/claude-code-action)
や、ワークフローのステップで実行する `claude -p`）の活動も、**自分の**活動として Spantail に
送れます。CI のランナーではサインインできないため、代わりに**環境用トークン**を発行して
シークレットに保存し、Claude Code がそのトークンで OpenTelemetry 経由で活動を送ります。

CI では **OpenTelemetry だけ**で記録します。[Claude Plugin](/ja/guides/tools/claude-plugin/) は
CI には設定せず、そのフックを CI で動かすことは想定していません。

## 1. 環境用トークンを発行する

1. Spantail の**設定 → 端末とアプリ**を開き、**トークンを追加**を選びます。
2. 置き場所が分かるラベル（たとえば `GitHub Actions: my-repo`）を付け、有効期間を 30 日・
   90 日（既定）・365 日・無期限から選びます。
3. トークンをコピーします。表示されるのはこのときだけです。

このトークンは活動を送ることしかできず（何も読み取れません）、送った活動は自分の活動になります。
置く場所ごとに 1 つずつ発行すると、ほかに影響を与えずに 1 つだけ失効させられます。

## 2. シークレットに保存する

GitHub リポジトリの **Settings → Secrets and variables → Actions** を開き、リポジトリの
シークレット（たとえば `SPANTAIL_INGEST_TOKEN`）を追加して、値にトークンを入れます。

## 3. ワークフローでテレメトリを有効にする

Claude Code のテレメトリ用の環境変数を設定し、シークレットから読んだトークンを静的な
`Authorization` ヘッダーにします。`<your-instance>` は Spantail のアドレスに置き換えます。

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
- `OTEL_METRICS_INCLUDE_REPOSITORY` でリポジトリの URL が加わり、セッションの記録先が
  決まります。
- `OTEL_METRIC_EXPORT_INTERVAL` は、メトリクスの送信間隔を既定の 60 秒から短くします。
  Claude Code は終了時に残りを送ろうとしますが、CI のジョブは短く、Claude Code が終了する前に
  止められたランナーでは、送られていない分が失われます。

## 記録されるもの

実行ごとに、自分のセッションとして記録されます。内容は
[Claude Code から記録するもの](/ja/guides/capturing-agents/#claude-code-から記録するもの)と同じで、
モデルごと・種類ごとのトークン、稼働時間、開始と終了、リポジトリです。

- **エージェント**は、Claude Code が使うアカウントで決まります。API キー
  （`ANTHROPIC_API_KEY`）なら **Claude Code - API** のエージェントに、サブスクリプションでの
  サインインならそのシートのエージェントに入ります。
- **記録先**は[いつもの決まり](/ja/guides/capturing-agents/#セッションの記録先)どおりです。
  ワークスペースの管理者がプロジェクトに紐付けたリポジトリなら、そのワークスペースの
  メンバーである限り、そのプロジェクトに入ります。それ以外は**その他**に入ります。
- **CI では記録されないもの**（フックが無いため）: タイトル、ブランチ、ボット名、明示の記録先。
  Spantail に届かなかった間の活動も、ジョブの終了とともにランナーのトランスクリプトが
  消えるため、あとから補われません。

## 失効と後片付け

トークンは**設定 → 端末とアプリ**の**環境用トークン**に、有効期限付きで並びます。使わなく
なったときや漏れたおそれがあるときは、その「⋯」メニューで失効させるとすぐに止まります。リポジトリの
シークレットも削除してください。同じメニューの**このトークンのセッションを削除…**で、そのトークンが送った記録を、
どのワークスペースのものもその他のものも削除できます。期限が切れる前に新しいトークンを発行し、
シークレットを差し替えます。
