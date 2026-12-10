# `demo-ja` データセット（日本語）

[`demo`](../demo/README.md) の日本語版です。構成は同じですが、すべてのワーク
スペースが日本語（`Asia/Tokyo`）で、キャストは `demo` と**重複しない別ユーザー**
（名前もメールも異なる）なので、2 つのデータセットがログイン情報を共有することは
ありません。`pnpm db:seed demo-ja` で投入します。投入コマンドやデータセットの
読み込み方法は [`packages/db/seed/README.md`](../../packages/db/seed/README.md)
を参照してください。

seed 用 YAML は [`db/seed/`](./db/seed) にあります。**宣言的なデータのみ**で、
作業記録・レポート・配信・共有などのアクティビティは、現在日時を基準に生成器が
実行時に導出します（再実行で再現します）。

## サインイン

各ユーザーは個別のパスワードを持ち、`pnpm db:seed` の完了時に画面へ表示されます。

| メール | 名前 | ロール |
| --- | --- | --- |
| `hanako@azumino.example` | 山田 花子 | インスタンス管理者 |
| `ichiro@azumino.example` | 鈴木 一郎 | テンプレート作成者 |
| `misaki@azumino.example` | 田中 美咲 | メンバー |
| `ken@azumino.example` | 佐藤 健 | メンバー |
| `yumi@azumino.example` | 高橋 由美 | メンバー |
| `daisuke@kanda.example` | 渡辺 大輔 | メンバー |

## 世界観

**あづみ野ソフトウェア** は架空の受託開発会社（インスタンスのオーナー＝社内
ワークスペース）で、エンジニアをクライアントのワークスペースに参画させています。

- **あづみ野ソフトウェア** — 社内。オーナー: **花子**。5 人全員がメンバー。
- **桜トレーディング** — クライアント。リード: **一郎**。参画: 一郎・由美・美咲。
- **富士メディア** — クライアント。リード: **美咲**。参画: 美咲・一郎・由美。
- **椿物流** — クライアント。リード: **健**。参画: 健・花子（日次リエゾン）。
- **神田システムズ** — クライアント。**大輔**が 1 人で運営。あづみ野のメンバーは
  誰も所属しないため、花子にはインスタンス管理者バイパス経由でのみ見えます。

全ワークスペースが `Asia/Tokyo` です。形は `demo` と対応しており、花子は社内の
日次ラインとクライアントの日次ラインを両方持ち、桜 + 富士を兼務する 2 人の
エンジニアはクロスワークスペースの日報を 1 通にまとめて提出します。

## 作業パターン・レポート・エージェント・ページング

これらの挙動は [`demo`](../demo/README.md) とまったく同じです。cadence と
`entries` の定義、日報／月報／クロスワークスペースの配信ルール、エージェント・
ボット・サインイン済みデバイス、GitHub の Issue/PR、画面ごとのページングと
ブランク状態の内訳はそちらの README を参照してください（人物は同じ役割で
対応します。例: Alice → 花子、Bilal → 一郎）。本データセットの違いはローカライズされた
内容と別ユーザーである点だけです。デフォルトのレポートテンプレートは、本データ
セットのロケール（日本語）で 1 件のみ登録されます。

`report-routes.yaml` は送信者と、まとめる対象のワークスペース（先頭がタイム
ゾーン・言語のアンカー）だけを宣言します。受信者はメンバーシップから導出されます。

## 一括インポートの検証データ

`pnpm generate-import demo-ja` が `import/work-entries.jsonl`（git 管理外）を
生成します。最初のワークスペース（あづみ野）向けの平日エントリ 3 年分で、
`spantail entries import` が読み込む形式です。

```sh
pnpm generate-import demo-ja
spantail entries import examples/demo-ja/import/work-entries.jsonl --workspace azumino
```

生成される行には `externalId` を付けていないため、同じファイルを再インポート
するとエントリは重複します（素の insert 経路の仕様どおり）。冪等な再インポート
を試す場合は、手作りのファイルに `externalId` を付けてください。

## R2 アセット

[`r2/`](./r2) はアップロードバケットを 1:1 で写します — ユーザーごとのアバター
(`avatars/<userId>`) とワークスペースごとのロゴ (`workspaces/<id>/logo`)。拡張子
なし・WebP で、シードの決定論的 id を名前に持ちます。バケットオブジェクトだけを
置く（ドキュメントは含めない）ので、単一の sync でバケットを再現できます:

```sh
aws s3 sync examples/demo-ja/r2 s3://<bucket> --content-type image/webp
```

`pnpm db:seed` がローカルバケットへ自動でアップロードします。同梱の画像は
`pnpm generate-avatars demo-ja`
([`generate-avatars.ts`](../../packages/db/seed/generate-avatars.ts)) が生成する
ライセンスフリーのプレースホルダで、ユーザーごとのシルエットとワークスペース
ごとのモノグラムです（アプリのイニシャルフォールバックとは別物）。実写への
差し替えはファイルを置き換えるだけでコード変更は不要です。リモートシードの
全手順は
[`packages/db/seed/README.md`](../../packages/db/seed/README.md#r2-assets)
を参照してください。

## ファイル

`db/seed/` には関心ごとに 1 つずつ YAML があります: `users` / `workspaces` /
`members` / `projects`（タスクの `activities` を含む）/ `work-patterns` /
`report-routes` / `instance`（機能トグル。本データセットではすべて有効）。
いずれも読み込み時に `packages/db/seed/schema.ts` で検証されます。
