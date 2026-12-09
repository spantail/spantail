---
title: Claude プラグイン
description: 取り込んだ Claude Code のセッションを補い、Claude Code から Spantail を操作。
---

**Claude Code 向け Spantail プラグイン**は、Spantail が取り込む Claude Code のセッションを補う
フックと、Claude Code の中から作業を記録しレポートを作るためのスキルとエージェントを追加します。

取り込みはプラグインではなく [CLI](/ja/guides/tools/cli/) から始めます。マシンごとに一度
`spantail signin` でサインインしてください（[エージェント活動を記録する](/ja/guides/capturing-agents/)を
参照）。以降、Claude Code は活動を OpenTelemetry で送ります。プラグインのフックは、
OpenTelemetry では届かないものを補います。

## インストール

まず CLI をインストールし、マシンでサインインします。

```bash
npm install --global spantail
spantail signin
```

続いて Claude Code でプラグインをインストールします。

```
/plugin marketplace add spantail/spantail
/plugin install spantail@spantail
```

プラグインを有効化すると、インスタンスの URL と、スキルの MCP サーバー用の**個人用 API トークン**
（任意。[スキルとエージェント](#スキルとエージェント)を参照）の入力を求められます。インストーラーに
スコープを聞かれたら **user scope** を選んでください。1 回のインストールで全リポジトリを
カバーします。フックはこれらの設定を使わず、マシンのサインインを使います。

## フックが補うもの

ターンの終わり（バックグラウンドで）とセッションの終わりに、フックが CLI
（`spantail hook claude-code`）を実行します。CLI はセッションのローカルのトランスクリプトを
読み直し、次のものを送ります。

- **タイトル**: セッションの名前、またはプランのタイトル（[セッションのタイトル](/ja/guides/capturing-agents/#セッションのタイトル)を参照）。
- セッションが作業した**ブランチ**と、関わった**プルリクエスト**。
- セッションが閉じたときの**終了時刻**。
- セッションが動いた**アカウント**。どの[エージェント](/ja/guides/#用語)が動かしたかがこれで分かります。
- トランスクリプトにある**モデル呼び出し**。Spantail に届かなかった間に OpenTelemetry の送信が
  失われたセッションを補います。両方の経路で届いた呼び出しは 1 回と数えます。
- **ボット名**: ボットが `SPANTAIL_BOT_NAME` を設定して Claude Code を動かした場合。

プロンプト、応答、ツールの入出力、ソースコードは送りません。フックがターンを遅らせたり、
セッションを失敗させたりすることはありません。CLI がないマシンや、サインインしていないマシンでは
何もしません。その理由は `/spantail:doctor` が教えてくれます。

## リポジトリのセッションの記録先を決める

Spantail は各セッションの記録先をリポジトリから決めます。ワークスペース管理者が
[プロジェクトに紐付けた](/ja/admin/github-integration/)リポジトリのセッションは、全員分が
そのプロジェクトに入ります。リポジトリの記録先のワークスペースとプロジェクトを自分で指定するには、
そのリポジトリで次を実行します。

```
/spantail:link
```

ワークスペースとプロジェクトの ID（サイドバーのワークスペース切り替えとプロジェクト一覧にある
コピーボタンでコピーできます）を尋ね、`.spantail/config.local.json` に書き込みます。個人用なので
git から外してください（まだ無視されていなければスキルが知らせます）。チームで共有するリンクには
`/spantail:link --shared` を使うと `.spantail/config.json` に書き込みます。一度コミットすれば、
協力者全員がそれを引き継ぎます。個人用ファイルがある間は、共有ファイルの内容はまるごと置き換えられます。
環境変数 `SPANTAIL_WORKSPACE_ID` と `SPANTAIL_PROJECT_ID` は両ファイルより優先されます。

これらのファイルに書けるのは `workspaceId` と `projectId` だけです。クローンしたリポジトリは
信頼できない入力なので、フックはそこからサーバーのアドレスやトークンを読みません。セッションは、
自分がメンバーであるワークスペースにしか記録されません。そうでなければ
[その他](/ja/guides/capturing-agents/#その他)に入ります。

## リポジトリを対象外にする

[リポジトリごとに送らないようにする](/ja/guides/capturing-agents/#リポジトリごとに送らないようにする)を
参照してください。リポジトリのエクスポーターを止める設定で、フックも止まります。

## スキルとエージェント

| 名前 | 用途 |
|---|---|
| `/spantail:log-work` | 作業記録を残します。指示した内容からでも、今のセッションの作業からでも作れます。 |
| `/spantail:log-work #N <時間> [日付]` | GitHub の Issue に対して記録します。サーバーがリポジトリの紐付け（[GitHub 連携](/ja/admin/github-integration/)を参照）からプロジェクトを決め、Issue のタイトルとラベルを埋めます。 |
| `/spantail:create-report` | レポートを作成します。保存前に必ずプレビューし、チームメイトや自分の受信トレイに送ることもできます。 |
| `/spantail:link [--shared]` | 今のリポジトリの記録先のワークスペースとプロジェクトを指定します（[上記](#リポジトリのセッションの記録先を決める)を参照）。 |
| `/spantail:doctor` | セッションが届かない、または違う場所に入る理由と、直し方を調べます。 |
| `spantail-work-analyst`（エージェント） | 作業記録の振り返り。 |
| `spantail-agent-activity-analyst`（エージェント） | エージェント活動の分析。 |

スキルと分析エージェントは**あなたとして**動くため、個人用 API トークンで
[Spantail の MCP 接続](/ja/guides/tools/mcp/)を使います。プラグインはこの MCP サーバーを
同梱しています。任意の `apiToken` を設定すると、インスタンスの `/mcp` に HTTP で接続します。
`/spantail:link` と `/spantail:doctor` は MCP なしで動きます。

ほかのクライアントから、またはプラグインなしで MCP を使うには、手動で登録してください。
[MCP](/ja/guides/tools/mcp/) を参照してください。

## プラグインなしで使う

サインインだけでも、Claude Code の活動は OpenTelemetry で取り込まれます。プラグインのフックが
なければ、セッションにはタイトル、ブランチ、プルリクエストが付かず、Spantail に届かなかった間に
OpenTelemetry で失われたものも補われません。
