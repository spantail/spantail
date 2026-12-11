---
title: CLI
description: spantail コマンドラインクライアント。
---

`spantail` はコマンドラインクライアントです。マシンでサインインして、そこで動かす Claude Code と
Codex のセッションを[取り込める](/ja/guides/capturing-agents/)ようにします。また、稼働中の
Spantail インスタンスの REST API と通信するので、Web アプリと同じこと — 作業記録の作成・管理、レポートの作成・送信・共有・
ディスカッション、受信トレイの確認 — をターミナルやスクリプトから行えます。管理業務（ユーザー、
ワークスペース、プロジェクト、テンプレート）は Web アプリで行います。

## インストール

```bash
npm install -g spantail
```

Node.js 24 以降が必要です。インストールせずに一度だけ実行するには、`spantail` の代わりに
`npx spantail` を使います。ただし `spantail signin` は別です。エージェントはインストールされた
`spantail` コマンドを実行するので、先にインストールしてください。

CLI は Spantail サーバとは独立にバージョニング・リリースされるため、CLI のバージョン番号は
インスタンスのバージョンとは無関係です。両者が接するのは REST API だけで、API は追加のみで
成長します。したがって新しいサーバは常に古い CLI で動きます。逆向きは機能が足りないことが
あるため、CLI は動作確認されている最も古いサーバより古いサーバに接続すると警告を表示します。
警告するだけで、ほとんどのコマンドはそのまま動きます。

## マシンでサインインする

マシンごとに一度サインインします。一度のサインインで、エージェントが取り込まれるようになり、
ほかのすべてのコマンドもあなたとして動くようになります。

```bash
spantail signin
# Server URL: https://spantail.example.com
# To sign in, open this page in a browser and approve the code BCDF-GHJK: …
```

ページを開き、同じコードが表示されていることを確かめ、CLI に許可すること（**読み取り**・**書き込み**、
チェックした場合だけ**管理**）と**アクセス範囲**（すべてのワークスペースか、選択したワークスペースと
プロジェクトだけ）を選んで承認します。マシンは**サインイン中の端末**の
1 つになり、CLI はその 2 つの資格情報を受け取ります。

- 書き込み専用の**取り込み用トークン**。エージェントはこれで活動を送ります。CLI は Claude Code と
  Codex のユーザー設定に OpenTelemetry の設定を書き込みます。エージェントは認証ヘッダーを CLI
  （`spantail otel-headers`）に問い合わせるので、トークンがそこに書かれることはありません。
- **API トークン**。ほかのコマンドと `spantail mcp` は、これで承認した権限とアクセス範囲の中で
  あなたとして動きます。CLI の手元にとどまり、エージェントの設定に書かれることも、ヘッダーヘルパーが
  返すことも、フックが送ることもありません。サインイン中の端末の管理はできません。アクセス範囲は
  あとから**設定 → サインイン中の端末**（**変更**）で変更できます。

複数のワークスペースに所属している場合、`signin` はコマンドが既定で使うワークスペースも尋ねます
（`--workspace` で指定できます）。

Codex にはフックも `hooks.json` に追加します。Codex で
一度 `/hooks` を実行して信頼してください。その後、実行中のエージェントのセッションを再起動します。
何が書き込まれるか、OpenTelemetry がすでに設定されているときにどうなるかは
[エージェント活動を記録する](/ja/guides/capturing-agents/#マシンでサインインする)を参照してください。

| コマンド | 説明 |
|---|---|
| `spantail signin` | マシンでサインインし、エージェントを設定（`--server`、端末一覧での名前の `--name`、既定のワークスペースの `--workspace`、`--replace-otel`、`--no-claude-code`、`--no-codex`）。もう一度サインインすると、2 つの資格情報も含めてマシンの以前のサインインを置き換えます。 |
| `spantail status` | マシンのサインイン、所属するワークスペースと既定のワークスペース、各エージェントが Spantail に送るかどうかを表示。 |
| `spantail signout` | マシンのサインイン（2 つの資格情報）を失効させ、`signin` が書き込んだものを削除。 |
| `spantail hook <claude-code\|codex>` | エージェントのフックが実行するもので、セッションの事実を送ります。自分で実行することはありません。 |

2 つの資格情報と既定のワークスペースは、自分だけが読める 1 つのファイル
`~/.config/spantail/signin.json`（モード `0600`）に保存されます。マシンは**設定 → サインイン中の
端末**に 1 つだけ表示され、そこで失効させるか `spantail signout` を実行すると、2 つの資格情報が
同時に止まります。

## 主なコマンド

```bash
spantail log "Fixed the build" --project website --duration 1h30m --tag ci
spantail log "Reviewed the fix" --project website --duration 45m --github acme/website#316 --github acme/website#352
spantail entries list --from 2026-06-01 --to 2026-06-30
spantail report create --template <template-id> --range last-week
spantail report view <report-id> > weekly.md
spantail report send <report-id> --to teammate@example.com --message "FYI"
```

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

#### 一括インポート（JSONL）

`spantail entries import` は、別のシステムから作業記録を移行するための
コマンドです。ファイルは 1 行につき 1 つの JSON オブジェクトです。

```json
{"project":"website","entryDate":"2024-07-15","durationMinutes":90,"description":"オンボーディングフローをレビュー","tags":["review"]}
```

各行のフィールド: `entryDate`（必須 — 日付は値のまま使われ、タイムゾーン
変換は行われません）、`durationMinutes`、`description`、および任意の
`project`（スラッグ。ない行は `--project` を使用）、`user`（作成者のメール
アドレス。ない行は `--user` を使用）、`note`、`tags`、`startedAt`、`endedAt`、
`externalId`。

既定では各エントリの作成者はあなた自身です。`user` フィールド（または
`--user`）はメールアドレスで別のアカウントにエントリを帰属させます — チーム
全体の履歴を 1 回でインポートする方法です — が、自分以外の作成者を指定できるの
は**インスタンス管理者**のみで、そのメールは対象ワークスペースのメンバーで
なければなりません。管理者以外は自分のエントリしかインポートできません。

まずファイル全体を検証します — 不正な行が 1 つでもあれば、何も送信する前に
行番号付きで失敗します。その後、エントリは 100 件ずつのアトミックなバッチで
送信されます（各リクエストは全件成功か全件失敗）。`--dry-run` を使うと、
インポートせずに検証とプロジェクトスラッグ・作成者メールの解決だけを行えます。

`externalId` は通常は省略します。移行元システムの ID を保持したい場合に
指定すると、その値がエントリの id になり（インスタンス全体でユニーク、
使える文字は `A-Za-z0-9._:-`、弱い ID には `legacy-123` のようにプレフィックス
を付けてください）、同じファイルを再インポートしたときに該当エントリは
重複ではなく更新になります。`externalId` のない行は再インポートで重複します。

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

各オプションの詳細は `spantail <command> --help` を実行してください。所要時間は分、または
時間／分の形式を受け付けます: `90`、`90m`、`2h`、`1h30m`。破壊的なコマンドは確認を求めます。
スクリプトでは `--yes` を渡してください。

## 設定

ワークスペースが必要なコマンドは `--workspace <slug>` を使い、指定がなければサインイン時に
選んだ既定にフォールバックします。

| 変数 | 意味 |
|---|---|
| `SPANTAIL_API_URL` | サーバーの指定がないときに `signin` が使うサーバー。コマンドは常にマシンのサインインを使い、トークンを渡す変数はありません。 |
| `SPANTAIL_CONFIG_DIR` | `signin.json` を置く別のディレクトリ。 |
| `SPANTAIL_WORKSPACE_ID`、`SPANTAIL_PROJECT_ID` | フックが読みます。セッションを送るワークスペースとプロジェクトで、リポジトリのリンクファイルより優先されます。 |
| `SPANTAIL_BOT_NAME` | フックが読みます。エージェントを動かすボットの名前で、セッションを報告するたびに送ります。自分で動かすセッションでは未設定か空にします。 |

誰もサインインしない場所で動くスクリプトは、CLI ではなく [OAuth アプリ](/ja/api/authentication/#oauth-アプリ)
で REST API を呼び出します。

## AI クライアントで使う

`spantail mcp` は、マシンがサインインしているユーザーとして、Spantail のツールを stdio で提供
します。[Claude Code プラグイン](/ja/guides/tools/claude-plugin/)のスキルとエージェントもこれを
使います。[MCP](/ja/guides/tools/mcp/) を参照してください。
