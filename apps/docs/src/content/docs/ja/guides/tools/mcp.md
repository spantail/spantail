---
title: MCP
description: AI クライアント向けのリモート /mcp と stdio MCP サーバー。
---

Spantail は **Model Context Protocol (MCP)** に対応しているため、AI クライアントが自分の
ツールを通じて、作業記録の作成・管理、検索、エージェント活動の閲覧、レポートの作成・閲覧・送信、
メッセージとそのディスカッションの処理をあなたのインスタンスに対して行えます。MCP は同じ REST API
のクライアントなので、トークンと同じ権限に従います。読み取りのツールには `read` スコープ、
何かを変更するツールには `write` スコープのトークンが必要です。

ツールセットは [CLI](/ja/guides/tools/cli/) より意図的に絞っており、共有リンクは人が起点に
なります。エージェントは作成したレポートを、Web アプリの**送信**と同じようにチームメンバーや
自分の受信トレイへ届けられます。また、届いたメッセージを処理できます。レポートごとに
リアクションやコメントを付け、既読にしたりアーカイブしたりします。

## 2つの接続方法

- **リモートエンドポイント** — インスタンスは `<instance>/mcp` を HTTP で公開します。
  リモート MCP サーバーに対応したクライアントで使います。
- **stdio サーバー** — stdio サーバーしか対応しないクライアント向けに、[CLI](/ja/guides/tools/cli/)
  から `spantail mcp` をローカルで実行します。保存済みの CLI 資格情報を使います。

## 認証

MCP は**個人用 API トークン**（[設定 → API トークン](/ja/guides/account-preferences/)）で認証
し、Bearer トークンとして渡します。トークンはあなたとして、あなたの権限で動作します。

マシンでサインインして受け取る取り込み用トークンはここでは**使えません**。取り込み専用で、エージェント活動の送信
しかできず、MCP ツールの呼び出しには使えません。[エージェント活動を記録する](/ja/guides/capturing-agents/)
を参照してください。

## Claude Code で設定する

[Claude Code 向け Spantail プラグイン](/ja/guides/tools/claude-plugin/)を使う場合は、
この MCP サーバーが同梱されています。プラグインの `apiToken` を設定すれば、以下の手動
設定は不要です。

stdio サーバーは1行で登録できます。

```bash
claude mcp add spantail -- spantail mcp
```

直接 HTTP で接続する場合は、クライアントを `<instance>/mcp` に向け、トークンを Bearer
資格情報として指定します。

## 利用できるツール

| ツール | 動作 |
|---|---|
| `list_workspaces` | ワークスペースを一覧（ID を解決するため最初に呼びます）。 |
| `list_projects` | ワークスペース内のプロジェクトを一覧。 |
| `log_work` | 作業記録を作成（GitHub の Issue・PR も付けられる）。 |
| `log_work_batch` | 最大 100 件の作業記録を 1 回のアトミックなリクエストで作成（全件か 0 件か）。`externalId` 付きのエントリは重複せずアップサートされます。 |
| `list_entries` | 作業記録を一覧（任意のフィルタ付き）。 |
| `update_entry` | 自分の作業記録を更新。 |
| `delete_entry` | 自分の作業記録を削除。 |
| `search` | 作業記録とレポートをテキストで検索。 |
| `list_report_templates` | インスタンスのレポートテンプレートを一覧。 |
| `list_reports` | 保存済みレポートを一覧。 |
| `get_report` | レポートを取得（描画済みの Markdown を含む）。 |
| `preview_report` | テンプレート・スコープ・期間からレポートを保存せずに描画。 |
| `create_report` | レポートを作成（名前を省略するとテンプレートの提案名を採用）。 |
| `update_report` | 既存レポートを変更したフィールドで再描画（新しいバージョンを追加）。 |
| `list_report_recipients` | レポートの送信先にできる人を一覧（レポートのワークスペースのメンバーから自分を除いたもの）。名前からユーザー ID を引くのに使います。 |
| `send_report` | レポートをチームメンバーや自分の受信トレイへ送信（メッセージは任意）。送るのはレポートの現在のバージョンで、後から更新しても送った内容は変わりません。所有者のみ実行でき、`write` スコープのトークンが必要です。 |
| `list_report_sends` | レポートの送信履歴を一覧（宛先・メッセージ・開封した人数）。 |
| `list_messages` | フォルダ内のメッセージを一覧（既定は `inbox`。ほかに `starred`・`sent`・`archive`・`trash`）。 |
| `get_message` | メッセージを開く。送信者、届いたレポートの Markdown、ディスカッションのキーになる `reportContentId` を返します。既読にはしません。 |
| `set_message_read` | 受信したメッセージを既読・未読にする。 |
| `set_message_flags` | メッセージをスター付き・アーカイブ・ゴミ箱にする（または元に戻す）。 |
| `get_report_discussion` | 送信されたレポートのディスカッションを取得（本文へのリアクションと、コメントとそのリアクション）。 |
| `add_report_comment` | 送信されたレポートにコメント（参加者のみ: レポートの所有者とそのバージョンの受信者）。 |
| `update_report_comment` | 自分のコメントを編集。 |
| `delete_report_comment` | 自分のコメントを削除。 |
| `add_report_reaction` | レポートの本文かコメントに自分のリアクション（例: `+1`）を付ける。すでに付いていればそのまま残ります。 |
| `remove_report_reaction` | レポートの本文かコメントから自分のリアクションを外す。付いていなければ何もしません。 |
| `get_agent_stats` | 期間指定の AI エージェント活動の集計（合計・日別・エージェント別）。 |
| `list_agent_entries` | AI エージェントのセッションを一覧（時間・トークン使用量・コンテキスト付き）。 |

### stdio 専用ツール

stdio サーバー（`spantail mcp`）は、ローカルのファイルシステムを読むツールを
追加で登録します — リモートの `/mcp` エンドポイントはサーバー上で動くため、
これらのツールは提供されません。

| ツール | 動作 |
|---|---|
| `import_work_entries` | ローカルの JSONL ファイルから作業記録を一括インポート（形式と挙動は [`spantail entries import`](/ja/guides/tools/cli/) と同じ）。 |
