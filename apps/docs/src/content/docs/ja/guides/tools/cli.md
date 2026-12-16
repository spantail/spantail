---
title: CLI
description: ターミナルやスクリプトから Spantail を使う。
---

このページを読むと、ターミナルから作業を記録し、記録を調べ、レポートを作って送れるようになります。

`spantail` コマンドは[エージェント活動の記録](/ja/guides/capturing-agents/)にも使うので、すでに入っているかもしれません。

## インストールしてサインインする

Node.js 24 以降が必要です。

```bash
npm install --global spantail
spantail signin
```

サインインのページで、コマンドが自分としてできることを選びます。手順は[エージェント活動を記録する](/ja/guides/capturing-agents/#パソコンでサインインする)にあります。複数のワークスペースに所属していると、ふだん使うワークスペースも聞かれます。

| コマンド | 説明 |
|---|---|
| `spantail signin` | このパソコンでサインインする。オプション: `--server`（アドレス）、`--name`（**サインインした端末**に出る名前）、`--workspace`（ふだん使うワークスペース）、`--no-claude-code` と `--no-codex`（エージェントを対象から外す）、`--replace-otel`（自分で設定した OpenTelemetry の設定を置き換える）。 |
| `spantail status` | 誰としてサインインしているか、所属するワークスペース、各エージェントが活動を送るかを表示する。 |
| `spantail signout` | サインアウトし、`signin` が設定したものを元に戻す。 |

## 使用例

```bash
spantail log "ビルドを修正" --project website --duration 1h30m --tag ci
spantail log "修正をレビュー" --project website --duration 45m --github acme/website#316
spantail entries list --from 2026-06-01 --to 2026-06-30
spantail report create --template <template-id> --range last-week
spantail report send <report-id> --to teammate@example.com --message "確認をお願いします"
```

作業時間は `90`、`90m`、`2h`、`1h30m` のように書きます。`--workspace <slug>` を付けなければ、ふだん使うワークスペースが対象です。削除するコマンドは実行前に確認します。スクリプトでは `--yes` を付けてください。

## コマンド

すべてのオプションは `spantail <command> --help` で見られます。

### 検索

| コマンド | 説明 |
|---|---|
| `spantail workspaces list` | 所属するワークスペースを一覧。 |
| `spantail projects list` | ワークスペース内のプロジェクトを一覧。 |
| `spantail search <query>` | 作業記録とレポートを横断検索。 |
| `spantail mcp` | AI クライアント向けの stdio [MCP](/ja/guides/tools/mcp/) サーバーを実行。 |

### 作業記録

| コマンド | 説明 |
|---|---|
| `spantail log <description>` | 作業記録を作成（`--project`、`--duration`、`--date`、`--note`、`--tag`、`--github`、`--session`）。`--github` を繰り返すと GitHub の Issue・PR を複数付けられ（`owner/repo#123` または URL）、`--session` を繰り返すとエージェントのセッションを id で複数紐付けられます。 |
| `spantail entries list` | 最近の作業記録を一覧（`--project`、`--from`、`--to`、`--limit`）。 |
| `spantail entries view <id>` | 作業記録 1 件の全項目を、GitHub の Issue・PR と紐付けたセッションの id とともに表示。 |
| `spantail entries edit <id>` | 自分の作業記録を更新（渡したフラグだけが変わります）。`--github` と `--session` は、作業記録の Issue・PR と紐付けたセッションを置き換えます（繰り返して複数指定）。`--clear-github` と `--clear-sessions` で外せます。 |
| `spantail entries delete <id>` | 自分の作業記録を削除（`--yes` がなければ確認）。 |
| `spantail entries stats` | 記録した時間と件数を、4 つまでのキー（`--group-by date,project,user,tag`。省くと全体の合計）でまとめる。タグのまとまりは重なる。 |
| `spantail entries tags` | スコープ内のタグを 1 行 1 つで一覧。 |
| `spantail entries import <file.jsonl>` | JSONL ファイルから作業記録を一括インポート（`--workspace`、`--project`、`--user`、`--dry-run`）。 |

### エージェント活動

| コマンド | 説明 |
|---|---|
| `spantail sessions list` | エージェントのセッションを、最後に動いた順に一覧。読めるワークスペースのもの、またはその他にある自分のもの（`--other`）。`--project`、`--agent`、`--product`、`--bot`、`--from`、`--to` で絞り込み、`--limit` と `--offset` でページを送れます。ID 列が `--session` に渡す値です。エージェントが報告していない値は 0 ではなく `unknown` と表示します。 |
| `spantail sessions summary` | エージェントのセッションを、4 つまでのキー（`--group-by agent,date`。キーは `agent`・`product`・`date`・`workspace`・`project`・`user`・`bot`）でまとめて集計。絞り込みは `sessions list` と同じで、`--mine` で自分のものすべて。まとまりとエージェントごとに 1 行で、件数、稼働時間、入力・出力トークン、稼働時間やトークンが不明な件数を出します。トークンはエージェントをまたいで合算しません。 |
| `spantail agents list` | 自分のエージェントを、アカウントから作った名前か付けた名前とともに一覧。ID 列が `--agent` に渡す値です。 |

### レポート

| コマンド | 説明 |
|---|---|
| `spantail report templates` | レポートテンプレートを ID 付きで一覧。 |
| `spantail report create` | テンプレートとフィルタからレポートを作成（`--template`、`--range` または `--from`/`--to`、`--project`、`--user`、`--tag`）。 |
| `spantail report preview` | 保存せずにレポートを描画。 |
| `spantail report list` | 保存済みレポートを ID 付きで 50 件ずつ一覧。`--limit` と `--offset` でページを送れます。 |
| `spantail report view <id>` | レポートの描画済み Markdown を標準出力に表示（状態は標準エラーへ）。 |
| `spantail report edit <id>` | 変更したフィールドで再描画（省略したフラグは現在値を維持）。 |
| `spantail report delete <id>` | レポートを削除（`--yes` がなければ確認）。 |

### 送信・共有・ディスカッション

| コマンド | 説明 |
|---|---|
| `spantail report recipients <id>` | レポートの送信先候補を一覧。 |
| `spantail report send <id>` | 凍結スナップショットを受信トレイに送信（`--to`、`--self`、`--message`）。 |
| `spantail report sends <id>` | 送信履歴を既読数付きで表示。 |
| `spantail report share <id>` | 公開共有リンクを作成（`--expires-in`、`--passcode`）。 |
| `spantail report shares <id>` | 共有リンクと状態を一覧。 |
| `spantail report unshare <share-id>` | 共有リンクを失効。 |
| `spantail report discussion <id>` | スレッドのリアクションとコメントを表示。`<id>` はレポート ID（現行バージョン）か、受信者の場合は受信トレイのメッセージ ID（配信されたバージョン）。 |
| `spantail report comment <id> <body>` | コメントを追加（自分のものは `--edit`/`--delete`）。 |
| `spantail report react <id> <emoji>` | 現行バージョンやコメントへのリアクションを切り替え（`--comment`）。 |

### 受信トレイ

| コマンド | 説明 |
|---|---|
| `spantail inbox list` | メールボックスのフォルダを 50 件ずつ一覧（`--folder inbox\|starred\|sent\|archive\|trash`）。`--limit` と `--offset` でページを送れます。 |
| `spantail inbox view <id>` | 受信したレポートのスナップショットを表示（既読にはしません）。 |
| `spantail inbox counts` | フォルダ別件数（未読数を含む）。 |
| `spantail inbox read <id>` / `unread <id>` / `read-all` | 既読状態を管理。 |
| `spantail inbox flag <id>` | スター／アーカイブ／ゴミ箱を切り替え（送信バッチは `--sent`）。 |

### 一括インポート（JSONL）

`spantail entries import` は、別のシステムから作業記録を移行するためのコマンドです。ファイルは 1 行につき 1 つの JSON オブジェクトです。

```json
{"project":"website","entryDate":"2024-07-15","durationMinutes":90,"description":"オンボーディングフローをレビュー","tags":["review"]}
```

各行のフィールド: `entryDate`（必須 — 日付は値のまま使われ、タイムゾーン変換は行われません）、`durationMinutes`、`description`、および任意の `project`（スラッグ。ない行は `--project` を使用）、`user`（作成者のメールアドレス。ない行は `--user` を使用）、`note`、`tags`、`startedAt`、`endedAt`、`externalId`。

既定では各エントリの作成者はあなた自身です。`user` フィールド（または `--user`）はメールアドレスで別のアカウントにエントリを帰属させます — チーム全体の履歴を 1 回でインポートする方法です — が、自分以外の作成者を指定できるのは**インスタンス管理者**のみで、そのメールは対象ワークスペースのメンバーでなければなりません。管理者以外は自分のエントリしかインポートできません。

まずファイル全体を検証します — 不正な行が 1 つでもあれば、何も送信する前に行番号付きで失敗します。その後、エントリは 100 件ずつのアトミックなバッチで送信されます（各リクエストは全件成功か全件失敗）。`--dry-run` を使うと、インポートせずに検証とプロジェクトスラッグ・作成者メールの解決だけを行えます。

`externalId` は通常は省略します。移行元システムの ID を保持したい場合に指定すると、その値がエントリの id になり（インスタンス全体でユニーク、使える文字は `A-Za-z0-9._:-`、弱い ID には `legacy-123` のようにプレフィックスを付けてください）、同じファイルを再インポートしたときに該当エントリは重複ではなく更新になります。`externalId` のない行は再インポートで重複します。

## 環境変数

| 変数 | 意味 |
|---|---|
| `SPANTAIL_API_URL` | アドレスを指定しないときに `signin` が候補にするアドレス。 |
| `SPANTAIL_CONFIG_DIR` | サインインの情報を `~/.config/spantail` の代わりに置く場所。 |
| `SPANTAIL_WORKSPACE_ID`、`SPANTAIL_PROJECT_ID` | この変数を付けて起動したエージェントのセッションの行き先。リポジトリの[リンクファイル](/ja/guides/tools/claude-plugin/#リポジトリのセッションの行き先を決める)より優先されます。 |
| `SPANTAIL_BOT_NAME` | エージェントを起動する[ボット](/ja/self-hosting/agent-telemetry/#ボット)の名前。 |

サーバーなど、誰もサインインしないところで動くスクリプトは、[REST API](/ja/api/authentication/#oauth-アプリ) を使います。

## サーバーが古いという警告が出たら

CLI は Spantail 本体とは別に更新されます。CLI が想定するより古い Spantail につなぐと、警告が出ます。ほとんどのコマンドはそのまま使えます。
