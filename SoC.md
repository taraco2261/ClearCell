```PlaneText
ClearCell/
├── clearcell.db              # [永続化実体] SQLite DB（セルデータ・表示設定・チャート・履歴・マクロ）
├── vite.config.ts            # [ビルド/開発設定] Vite設定。/ws を Bunサーバー(3000)へプロキシ
├── tsconfig.json             # [型設定] Bun型 + DOM型を統合した厳格なTypeScript設定
└── src/
    ├── shared/               # 【共通レイヤー】フロント・バック双方から参照される純粋ロジックと型
    │   ├── types.ts          #   DataObject / DisplayObject / ChartWidget / WebSocket通信プロトコル定義
    │   └── csv.ts            #   RFC 4180準拠CSVパーサー・シリアライザー（BOM処理・型推論ロジック）
    │
    ├── server/               # 【バックエンド】状態管理・永続化・コマンド評価エンジン
    │   ├── index.ts          #   Bun.serve + Hono エントリーポイント。WSメッセージのルーティングと
    │   │                     #   ユーザー直接編集（USER_EDIT_CELL）時のリアクティブマクロ発火制御
    │   ├── store.ts          #   インメモリ状態保持・座標正規化・ターゲット解決($sel/範囲)・
    │   │                     #   20段階Undo/Redoスナップショット管理・CSV展開/抽出ロジック
    │   ├── evaluator.ts      #   ターミナル入力文字列のJS/TS式評価器。組み込みAPI群の注入と
    │   │                     #   ネスト実行時のスナップショット重複防止制御
    │   └── db.ts             #   bun:sqlite ラッパー。テーブル初期化・マイグレーション・トランザクション保存
    │
    └── client/               # 【フロントエンド】描画専用ビュー層（ビジネスロジックを持たない）
        ├── index.html        #   HTMLシェル。Glide Data Grid オーバーレイ編集用の #portal を保持
        ├── main.tsx          #   Reactマウントポイント & ライブラリCSS読み込み
        ├── App.tsx           #   全体レイアウト統合・WebSocketライフサイクル管理・CSVファイルI/O
        └── components/
            ├── DataGridPane.tsx   # DataObjectとDisplayObjectを合成してCanvas描画。
            │                      # styleRule評価とリアクティブセルの視覚インジケーター描画
            ├── ToolbarPane.tsx    # コマンド発行型UIツールバー（Undo/Redo・配色・頻出Unit・CSV入出力）
            ├── DashboardPane.tsx  # 読み取り専用ビュー層。選択範囲ライブ統計とSVGチャート/KPI描画
            └── TerminalPane.tsx   # xterm.js ラッパー。右クリックコピペ・全角対応カーソル移動・
                                   # Tab補完インテリセンス・自動閉じカッコ制御
```