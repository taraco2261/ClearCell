# ClearCell

数式セルを廃止し、**データ層・表示層・操作（ターミナルコマンド＆パイプライン）**を明確に分離した、ローカル完結型のプログラマブル・スプレッドシートツールです。

---

## 主な特徴

* **データと表示の完全分離（Separation of Concerns）**
  * セルの「値・型スキーマ・リアクティブ式（`data_cells`）」と「背景色・文字色・書式・ロック状態（`display_cells`）」を独立して管理します。
* **JavaScript 式評価 ＆ `|>` ストリームパイプライン**
  * 統合ターミナル（xterm.js）から選択範囲（`$sel`）や名前付きレンジに対して JS 式や `|>` パイプラインを実行し、フィルタ・変換・集計・一括書き込みを行えます。
* **業務利用を見据えた安全設計**
  * **SQLite WAL モード ＋ 自動チェックポイント:** 起動時の世代別自動バックアップ（直近10世代ローテーション）、`VACUUM INTO` による任意ラベルのスナップショット作成・復元（`snapshot` / `restore`）。
  * **書き込み保護 ＆ 監査ログ:** セル範囲の読み取り専用ロック（`lock` / `unlock`）、100セル超の一括変更ガード（`--force` で解除）、変更操作の監査ログ記録（`audit`）。
* **シンタックスハイライト ＆ 動的補完**
  * レインボー括弧（ネスト深さ別の色分け）、コマンド・変数・文字列・数値のリアルタイム色分けと、`COMMAND_REGISTRY` 連動の Tab 補完を備えています。
* **単体バイナリ化（`.exe`）＆ 任意 DB 切り替え**
  * CLI 引数またはターミナルの `open("path/to/file.db")` でプロジェクトごとの SQLite DB を瞬時に切り替えられます。

---

## セットアップと起動

### 開発モードで起動
```bash
bun install
bun run build
bun run start -- ./clearcell.db
```

起動後、ブラウザで http://localhost:3000 を開きます。

Windows 単体バイナリ（.exe）のビルド ＆ インストール
フロントエンド資産（dist/）をバイナリ内部へ埋め込み、単体実行ファイルとしてビルドおよびユーザー PATH へ登録できます。

```
# ビルドのみ（./release/clearcell.exe を生成）
bun run compile:win

# ビルド ＋ %LOCALAPPDATA%\ClearCell への配置 ＆ PATH 登録
powershell -ExecutionPolicy Bypass -File ./scripts/installer.ps1
```

インストール後は、任意のディレクトリからコマンド一発で起動できます（ブラウザも自動で開きます）。

```
clearcell myproject.db
clearcell ./work.db --port 3001 --no-open
```

# 主要コマンドリファレンス

## データ操作 ＆ パイプライン（|>）

| コマンド | 説明 | 例 |
|---|---|---|
|set(target, val, unit?)|セル値（と任意の単位）を設定|set($sel, 1200, "JPY")|
|map(target, fn)|関数で値を一括変換|map("B2:B10", x => x * 1.1)|
|fill(target, val)|指定値で一括埋め|fill($sel, 0)|
|seq(target, start, step)|連番を生成|seq("A2:A10", 1, 1)|
|clear(target, mode?)|値または装飾を消去（'all' / 'value' / 'style'）|clear($sel)|
|filter(fn) / sort(order?)|パイプライン上の要素を抽出・ソート|$sales \|> filter(v => v >= 1000) \|> sort("desc")|
|uniq() / stat()|重複排除 / 件数・合計・平均・最小・最大を表示|$sales \|> stat()|
|write(target)|パイプラインの結果を指定範囲へ書き込み|$sales \|> map(v => v \| 0) \|> write("D2:D10")|
---

## DB 管理・名前定義・安全策
|コマンド|説明|例|
|---|---|---|
|open(path)|別の SQLite DB ファイルへ動的切り替え|open("./archive.db")|
|db()|現在開いている DB のフルパスを表示|db()|
|snapshot(label) / restore(label)|スナップショットの作成 / 復元（一覧は snapshots()）|snapshot("before_update")|
|def(name, range?)|永続変数（名前付きレンジ）を DB に保存（一覧は defs()）|def("sales", "B2:B20")|
|lock(target) / unlock(target)|セル範囲の読み取り専用ロック / 解除（一覧は locks()）|lock("A1:B10")|
|validate(target)|スキーマ型と実際の値の整合性を検証|validate("B2:B20")|
|audit(limit?)|DB を変更したコマンドの監査ログを表示|audit(20)|
|undo() / redo()|直前の変更の取り消し / やり直し|undo()|
---
# ディレクトリ構成
```
ClearCell/
├── scripts/
│   ├── embed-assets.ts       # dist/ 静的資産を TS モジュールへ Base64 埋め込み
│   ├── installer.ps1         # Windows 用バイナリ配置 ＆ PATH 登録スクリプト
│   └── sync-gdrive.ps1       # Google Drive ミラーリングスクリプト
├── src/
│   ├── shared/
│   │   ├── types.ts          # セル・表示・チャート・WebSocket 通信型定義
│   │   ├── commandRegistry.ts# コマンドメタデータ（補完・ヘルプ・ハイライトの単一信頼源）
│   │   ├── lexer.ts          # 共通レキサー・レインボー括弧ハイライター・|> 分割パーサー
│   │   └── csv.ts            # RFC4180 CSV パーサー ＆ シリアライザー
│   ├── server/
│   │   ├── index.ts          # Bun HTTP / WebSocket サーバー・CLI 引数・埋め込み配信
│   │   ├── db.ts             # bun:sqlite 永続化・WAL管理・自動バックアップ・スナップショット
│   │   ├── store.ts          # インメモリ状態管理・Undo/Redo・名前定義解決
│   │   ├── evaluator.ts      # JS 式 ＆ |> パイプライン評価エンジン・ロック／件数ガード
│   │   └── embeddedAssets.ts # ビルド時生成の埋め込みアセット（開発時は空オブジェクト）
│   └── client/
│       └── components/
│           └── TerminalPane.tsx # xterm.js ターミナル・ANSI ハイライト・動的補完 UI
└── package.json
```
