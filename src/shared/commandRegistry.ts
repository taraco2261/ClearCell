export interface CommandMeta {
  name: string;
  insertText: string;
  description: string;
  category: 'data' | 'stats' | 'style' | 'db' | 'macro' | 'chart' | 'util';
}

export const COMMAND_REGISTRY: CommandMeta[] = [
  // データ操作
  { name: 'set', insertText: 'set(', description: '値や単位・スキーマを設定', category: 'data' },
  { name: 'map', insertText: 'map(', description: '関数で値を一括変換', category: 'data' },
  { name: 'fill', insertText: 'fill(', description: '指定値で一括埋め', category: 'data' },
  { name: 'seq', insertText: 'seq(', description: '連番を生成', category: 'data' },
  { name: 'clear', insertText: 'clear(', description: '値または装飾を消去', category: 'data' },
  { name: 'vals', insertText: 'vals(', description: '対象範囲の値配列を取得', category: 'data' },
  { name: 'cell', insertText: 'cell(', description: '単一セルを取得', category: 'data' },
  { name: 'schema', insertText: 'schema(', description: 'データ型・単位を設定', category: 'data' },
  // 集計
  { name: 'sum', insertText: 'sum(', description: '合計を計算', category: 'stats' },
  { name: 'avg', insertText: 'avg(', description: '平均を計算', category: 'stats' },
  // 装飾・リアクティブ
  { name: 'style', insertText: 'style(', description: '背景色・文字色・書式を設定', category: 'style' },
  { name: 'rule', insertText: 'rule(', description: '条件付き書式ルールを設定', category: 'style' },
  { name: 'reactive', insertText: 'reactive(', description: 'リアクティブ計算式を設定', category: 'style' },
  { name: 'reactiveFromHistory', insertText: 'reactiveFromHistory(', description: '履歴からリアクティブ式を設定', category: 'style' },
  // DB・名前定義・履歴
  { name: 'open', insertText: 'open(', description: '別のSQLite DBファイルを開く', category: 'db' },
  { name: 'db', insertText: 'db()', description: '現在のDBファイルパスを表示', category: 'db' },
  { name: 'snapshot', insertText: 'snapshot(', description: 'DBスナップショットを作成', category: 'db' },
  { name: 'restore', insertText: 'restore(', description: 'DBスナップショットを復元', category: 'db' },
  { name: 'snapshots', insertText: 'snapshots()', description: 'スナップショット一覧を表示', category: 'db' },
  { name: 'def', insertText: 'def(', description: '名前付きレンジ（永続変数）を定義', category: 'db' },
  { name: 'undef', insertText: 'undef(', description: '名前付きレンジを削除', category: 'db' },
  { name: 'defs', insertText: 'defs()', description: '名前付きレンジ一覧を表示', category: 'db' },
  { name: 'audit', insertText: 'audit(', description: '変更監査ログを表示', category: 'db' },
  { name: 'history', insertText: 'history()', description: 'コマンド履歴を表示', category: 'db' },
  { name: 'undo', insertText: 'undo()', description: '直前の変更を取り消す', category: 'db' },
  { name: 'redo', insertText: 'redo()', description: '取り消した変更をやり直す', category: 'db' },
  // マクロ
  { name: 'macro', insertText: 'macro(', description: 'マクロを保存', category: 'macro' },
  { name: 'macroFromHistory', insertText: 'macroFromHistory(', description: '履歴IDからマクロを保存', category: 'macro' },
  { name: 'run', insertText: 'run(', description: '保存済みマクロを実行', category: 'macro' },
  { name: 'macros', insertText: 'macros()', description: '保存済みマクロ一覧を表示', category: 'macro' },
  { name: 'delMacro', insertText: 'delMacro(', description: 'マクロを削除', category: 'macro' },
  // ダッシュボード
  { name: 'chart', insertText: 'chart(', description: 'チャートウィジェットを追加', category: 'chart' },
  { name: 'kpi', insertText: 'kpi(', description: 'KPIカードを追加', category: 'chart' },
  { name: 'charts', insertText: 'charts()', description: 'ウィジェット一覧を表示', category: 'chart' },
  { name: 'delChart', insertText: 'delChart(', description: 'ウィジェットを削除', category: 'chart' },
  { name: 'clearCharts', insertText: 'clearCharts()', description: '全ウィジェットを削除', category: 'chart' },
  // パイプライン・業務安全策
  { name: 'filter', insertText: 'filter(', description: '条件に一致する要素・セルを抽出', category: 'data' },
  { name: 'sort', insertText: 'sort(', description: '値を昇順/降順でソート', category: 'data' },
  { name: 'uniq', insertText: 'uniq(', description: '重複を除いた一意な値一覧を取得', category: 'stats' },
  { name: 'stat', insertText: 'stat(', description: '件数・合計・平均・最小・最大を一括表示', category: 'stats' },
  { name: 'write', insertText: 'write(', description: 'パイプラインの結果を指定範囲へ書き込み', category: 'data' },
  { name: 'lock', insertText: 'lock(', description: 'セル範囲を読み取り専用ロック', category: 'db' },
  { name: 'unlock', insertText: 'unlock(', description: 'セル範囲のロックを解除', category: 'db' },
  { name: 'locks', insertText: 'locks()', description: 'ロック中のセル数を確認', category: 'db' },
  { name: 'validate', insertText: 'validate(', description: 'スキーマ型と実際の値の整合性を検証', category: 'db' },
  // ユーティリティ
  { name: 'help', insertText: 'help()', description: 'コマンド一覧を表示', category: 'util' },
  { name: 'now', insertText: 'now()', description: '現在日時（ローカル）を取得', category: 'util' },
  { name: 'utcNow', insertText: 'utcNow()', description: '現在日時（UTC）を取得', category: 'util' },
  { name: 'today', insertText: 'today()', description: '今日の日付を取得', category: 'util' },
  { name: 'unixNow', insertText: 'unixNow()', description: '現在のUNIXタイムスタンプを取得', category: 'util' },
];

export const BUILTIN_VARS = ['$sel', '$self'];

export const COMMAND_NAME_SET = new Set(COMMAND_REGISTRY.map((c) => c.name));