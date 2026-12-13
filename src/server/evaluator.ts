import { inspect } from 'node:util';
import type { ChartWidget, DataObject, DisplayObject } from '../shared/types';
import type { CellTarget, ClearCellStore } from './store';
import { COMMAND_REGISTRY } from '../shared/commandRegistry';
import { splitPipelineStages } from '../shared/lexer';

export interface EvalResult {
  output: string;
  isError: boolean;
  mutated: boolean;
  skipSnapshot?: boolean;
}

export interface EvalContext {
  selfCell?: DataObject;
  isNested?: boolean;
}

function inferType(value: unknown): DataObject['schema']['type'] {
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  if (value instanceof Date) return 'date';
  if (typeof value === 'object' && value !== null) return 'json';
  return 'string';
}

export function evaluateCommand(
  command: string,
  store: ClearCellStore,
  ctx: EvalContext = {}
): EvalResult {
  let mutated = false;
  let snapshotTaken = false;
  let skipSnapshot = false;
  const isForce = /\s--force\s*$/.test(command);
  const cleanCommand = isForce ? command.replace(/\s--force\s*$/, '').trim() : command.trim();
  const BULK_LIMIT = 100;

  const assertWritable = (cells: DataObject[]) => {
    const lockedIds = cells
      .filter((c) => store.display[c.id]?.locked)
      .map((c) => c.id);
    if (lockedIds.length > 0) {
      throw new Error(
        `Protected cells locked (${lockedIds.slice(0, 5).join(', ')}${lockedIds.length > 5 ? '...' : ''}). Use unlock() first.`
      );
    }
    if (!isForce && !ctx.isNested && cells.length > BULK_LIMIT) {
      throw new Error(
        `Safety guard: ${cells.length} cells will be modified (> ${BULK_LIMIT}). Append " --force" to execute.`
      );
    }
  };
  const ensureSnapshot = () => {
    if (!ctx.isNested && !snapshotTaken) {
      store.pushSnapshot();
      snapshotTaken = true;
    }
  };

  const $sel = ctx.selfCell ? [ctx.selfCell] : store.getSelectedCells();
  const $self = ctx.selfCell ?? $sel[0] ?? null;

  const applyValueToCell = (
    cell: DataObject,
    value: unknown,
    schema?: Partial<DataObject['schema']>
  ) => {
    cell.value = value;
    cell.schema = {
      type: schema?.type ?? (value === null ? 'string' : inferType(value)),
      unit: schema?.unit !== undefined ? schema.unit : cell.schema.unit,
    };
    cell.updatedAt = Date.now();
  };

  const namedRangeProps: Record<string, DataObject[]> = {};
  for (const [name, expr] of Object.entries(store.namedRanges)) {
    Object.defineProperty(namedRangeProps, `$${name}`, {
      enumerable: true,
      get: () => store.resolveTargets(expr),
    });
  }

  let pipeInput: unknown = undefined;
  const toValues = (src: unknown): unknown[] => {
    if (Array.isArray(src)) {
      return src.map((item) =>
        item && typeof item === 'object' && 'value' in item ? (item as DataObject).value : item
      );
    }
    if (typeof src === 'string') {
      return store.resolveTargets(src).map((c) => c.value);
    }
    return src === undefined ? [] : [src];
  };

  const api = {
    ...namedRangeProps,
    $sel,
    $self,
    data: store.data,
    display: store.display,

    // --- 定型値ヘルパー ---
    utcNow: () => new Date().toISOString(),
    now: () => {
      const d = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    },
    today: () => {
      const d = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    },
    unixNow: () => Math.floor(Date.now() / 1000),

    // --- Undo / Redo ---
    undo: () => {
      const ok = store.undo();
      if (!ok) return 'Nothing to undo.';
      mutated = true;
      skipSnapshot = true;
      return 'Undo completed.';
    },
    redo: () => {
      const ok = store.redo();
      if (!ok) return 'Nothing to redo.';
      mutated = true;
      skipSnapshot = true;
      return 'Redo completed.';
    },

    // --- セル参照・集計 ---
    cell: (ref: string): DataObject => {
      const id = store.normalizeId(ref);
      return store.getOrCreateCell(id);
    },

    vals: (target: CellTarget = $sel) => store.resolveTargets(target).map((c) => c.value),

    sum: (target: CellTarget = $sel) =>
      store
        .resolveTargets(target)
        .reduce((acc, c) => (typeof c.value === 'number' ? acc + c.value : acc), 0),

    avg: (target: CellTarget = $sel) => {
      const nums = store
        .resolveTargets(target)
        .map((c) => c.value)
        .filter((v): v is number => typeof v === 'number');
      return nums.length === 0 ? 0 : nums.reduce((a, b) => a + b, 0) / nums.length;
    },

    // --- 単一 & 範囲の統一書き込み ---
    set: (target: CellTarget, value: unknown, schema?: Partial<DataObject['schema']>) => {
      const cells = store.resolveTargets(target);
      if (cells.length === 0) return 'No target cells.';
      assertWritable(cells);
      ensureSnapshot();
      for (const cell of cells) {
        applyValueToCell(cell, value, schema);
      }
      mutated = true;
      return cells.length === 1 ? cells[0] : `Set ${cells.length} cell(s).`;
    },

    map: (
      target: CellTarget,
      mapper: (val: any, idx: number, cell: DataObject) => unknown
    ) => {
      const cells = store.resolveTargets(target);
      if (cells.length === 0) return 'No target cells.';
      assertWritable(cells);
      ensureSnapshot();
      cells.forEach((cell, idx) => {
        const nextVal = mapper(cell.value, idx, cell);
        applyValueToCell(cell, nextVal);
      });
      mutated = true;
      return `Mapped ${cells.length} cell(s).`;
    },

    update: (
      target: CellTarget,
      updater: (val: any, cell: DataObject, idx: number) => unknown
    ) => {
      const cells = store.resolveTargets(target);
      if (cells.length === 0) return 'No target cells.';
      assertWritable(cells);
      ensureSnapshot();
      cells.forEach((cell, idx) => {
        const nextVal = updater(cell.value, cell, idx);
        applyValueToCell(cell, nextVal);
      });
      mutated = true;
      return `Updated ${cells.length} cell(s).`;
    },

    fill: (
      target: CellTarget,
      source: unknown[] | ((idx: number, cell: DataObject) => unknown)
    ) => {
      const cells = store.resolveTargets(target);
      if (cells.length === 0) return 'No target cells.';
      assertWritable(cells);
      ensureSnapshot();
      if (typeof source === 'function') {
        cells.forEach((cell, idx) => {
          applyValueToCell(cell, (source as (idx: number, cell: DataObject) => unknown)(idx, cell));
        });
      } else if (Array.isArray(source)) {
        const count = Math.min(cells.length, source.length);
        for (let i = 0; i < count; i++) {
          applyValueToCell(cells[i]!, source[i]);
        }
      }
      mutated = true;
      return `Filled ${cells.length} cell(s).`;
    },

    seq: (target: CellTarget = $sel, start = 1, step = 1) => {
      const cells = store.resolveTargets(target);
      if (cells.length === 0) return 'No target cells.';
      assertWritable(cells);
      ensureSnapshot();
      cells.forEach((cell, idx) => {
        applyValueToCell(cell, start + idx * step, { type: 'number' });
      });
      mutated = true;
      return `Generated sequence (${start}, step ${step}) for ${cells.length} cell(s).`;
    },

    clear: (target: CellTarget = $sel) => {
      const cells = store.resolveTargets(target);
      if (cells.length === 0) return 'No target cells.';
      assertWritable(cells);
      ensureSnapshot();
      for (const cell of cells) {
        delete store.data[cell.id];
        delete store.display[cell.id];
      }
      mutated = true;
      return `Cleared ${cells.length} cell(s).`;
    },

    // --- スキーマ・見た目操作（null渡しで個別プロパティ解除対応） ---
    schema: (target: CellTarget, patch: { type?: DataObject['schema']['type']; unit?: string | null }) => {
      const cells = store.resolveTargets(target);
      if (cells.length === 0) return 'No target cells.';
      ensureSnapshot();
      cells.forEach((cell) => {
        if (patch.type !== undefined) cell.schema.type = patch.type;
        if (patch.unit === null) {
          delete cell.schema.unit;
        } else if (patch.unit !== undefined) {
          cell.schema.unit = patch.unit;
        }
        cell.updatedAt = Date.now();
      });
      mutated = true;
      return `Updated schema for ${cells.length} cell(s).`;
    },

    style: (
      target: CellTarget,
      patch: { bgColor?: string | null; textColor?: string | null; format?: string | null }
    ) => {
      const cells = store.resolveTargets(target);
      if (cells.length === 0) return 'No target cells.';
      ensureSnapshot();
      cells.forEach((cell) => {
        const prev = store.display[cell.id] ?? { cellId: cell.id };
        const next: DisplayObject = { ...prev };
        if (patch.bgColor === null) delete next.bgColor;
        else if (patch.bgColor !== undefined) next.bgColor = patch.bgColor;

        if (patch.textColor === null) delete next.textColor;
        else if (patch.textColor !== undefined) next.textColor = patch.textColor;

        if (patch.format === null) delete next.format;
        else if (patch.format !== undefined) next.format = patch.format;

        store.display[cell.id] = next;
      });
      mutated = true;
      return `Updated style for ${cells.length} cell(s).`;
    },

    rule: (target: CellTarget, ruleExpr: string | null) => {
      const cells = store.resolveTargets(target);
      ensureSnapshot();
      cells.forEach((cell) => {
        const prev = store.display[cell.id] ?? { cellId: cell.id };
        if (ruleExpr === null) {
          delete prev.styleRule;
        } else {
          prev.styleRule = ruleExpr;
        }
        store.display[cell.id] = prev;
      });
      mutated = true;
      return ruleExpr
        ? `Dynamic style rule applied to ${cells.length} cell(s).`
        : `Dynamic style rule cleared for ${cells.length} cell(s).`;
    },

    // --- リアクティブセル設定 ---
    reactive: (target: CellTarget, macroName: string | null) => {
      const cells = store.resolveTargets(target);
      if (macroName !== null) {
        const m = store.db.getMacro(macroName);
        if (!m) throw new Error(`Macro '${macroName}' does not exist. Create it first.`);
      }
      ensureSnapshot();
      cells.forEach((cell) => {
        if (macroName === null) {
          delete cell.reactiveMacro;
        } else {
          cell.reactiveMacro = macroName;
        }
        cell.updatedAt = Date.now();
      });
      mutated = true;
      return macroName
        ? `Bound reactive macro '${macroName}' to ${cells.length} cell(s).`
        : `Unbound reactive macro from ${cells.length} cell(s).`;
    },

    reactiveFromHistory: (target: CellTarget, macroName: string, historyIds: number[]) => {
      const cells = store.resolveTargets(target);
      const entries = store.db.getHistoryByIds(historyIds);
      if (entries.length === 0) {
        throw new Error(`No history found for IDs: ${historyIds.join(', ')}`);
      }
      ensureSnapshot();
      const combinedCode = entries.map((e) => e.command).join(';\n');
      store.db.saveMacro(macroName, combinedCode, 'Created from history for reactive cell');
      cells.forEach((cell) => {
        cell.reactiveMacro = macroName;
        cell.updatedAt = Date.now();
      });
      mutated = true;
      return `Created macro '${macroName}' & bound to ${cells.length} reactive cell(s).`;
    },

    // --- ダッシュボード操作 ---
    chart: (title: string, type: 'bar' | 'line', labelRange: string, valueRange: string) => {
      const widget: ChartWidget = {
        id: `chart_${Date.now()}`,
        title,
        type,
        labelRange,
        valueRange,
      };
      store.db.saveChart(widget);
      store.charts = store.db.loadAll().charts;
      mutated = true;
      skipSnapshot = true;
      return `Chart '${title}' (${type}) added to dashboard.`;
    },

    kpi: (title: string, valueRange: string) => {
      const widget: ChartWidget = {
        id: `kpi_${Date.now()}`,
        title,
        type: 'kpi',
        valueRange,
      };
      store.db.saveChart(widget);
      store.charts = store.db.loadAll().charts;
      mutated = true;
      skipSnapshot = true;
      return `KPI '${title}' (${valueRange}) added to dashboard.`;
    },

    charts: () => {
      if (store.charts.length === 0) return 'No charts on dashboard.';
      return store.charts
        .map(
          (c) =>
            `• [${c.type.toUpperCase()}] ${c.title} (${c.labelRange ? `${c.labelRange} -> ` : ''}${c.valueRange})`
        )
        .join('\n');
    },

    delChart: (titleOrId: string) => {
      const ok = store.db.deleteChart(titleOrId);
      if (ok) {
        store.charts = store.db.loadAll().charts;
        mutated = true;
        skipSnapshot = true;
        return `Chart '${titleOrId}' removed.`;
      }
      return `Chart '${titleOrId}' not found.`;
    },

    clearCharts: () => {
      store.db.clearCharts();
      store.charts = [];
      mutated = true;
      skipSnapshot = true;
      return 'All dashboard widgets cleared.';
    },

    // --- 履歴・マクロ管理 ---
    history: (limit = 20) => {
      const entries = store.db.getRecentHistory(limit);
      if (entries.length === 0) return 'No history.';
      return entries.map((e) => `[${e.id}] ${e.command}`).join('\n');
    },

    macro: (name: string, code: string, description = '') => {
      store.db.saveMacro(name, code, description);
      return `Macro '${name}' saved.`;
    },

    macroFromHistory: (name: string, historyIds: number[], description = '') => {
      const entries = store.db.getHistoryByIds(historyIds);
      if (entries.length === 0) {
        throw new Error(`No history found for IDs: ${historyIds.join(', ')}`);
      }
      const combinedCode = entries.map((e) => e.command).join(';\n');
      store.db.saveMacro(name, combinedCode, description);
      return `Macro '${name}' created from ${entries.length} command(s):\n${combinedCode}`;
    },

    run: (name: string) => {
      const m = store.db.getMacro(name);
      if (!m) throw new Error(`Macro '${name}' not found.`);
      ensureSnapshot();
      const res = evaluateCommand(m.code, store, { ...ctx, isNested: true });
      if (res.mutated) mutated = true;
      if (res.isError) throw new Error(res.output.trim());
      return res.output.trim();
    },

    macros: () => {
      const list = store.db.listMacros();
      if (list.length === 0) return 'No macros registered.';
      return list
        .map(
          (m) =>
            `• ${m.name}${m.description ? ` (${m.description})` : ''}\n    ${m.code.replace(/\n/g, '\n    ')}`
        )
        .join('\n');
    },

    delMacro: (name: string) => {
      const ok = store.db.deleteMacro(name);
      return ok ? `Macro '${name}' deleted.` : `Macro '${name}' not found.`;
    },
    
    // --- CSV 入出力コマンド ---
    importCsv: (csvText: string, startRef?: string) => {
      let startCol = store.currentSelection?.start.col ?? 0;
      let startRow = store.currentSelection?.start.row ?? 0;
      if (startRef) {
        const norm = store.normalizeId(startRef);
        const [c, r] = norm.split(':').map(Number);
        startCol = c ?? 0;
        startRow = r ?? 0;
      }
      // ロック済みセルが開始位置付近にあれば事前ブロック
      const lockedAny = Object.keys(store.display).filter((id) => store.display[id]?.locked);
      if (lockedAny.length > 0) {
        const lines = csvText.split(/\r?\n/).filter((l) => l.length > 0);
        const targetIds: DataObject[] = [];
        for (let r = 0; r < lines.length; r++) {
          for (let c = 0; c < (lines[r]?.split(',').length ?? 0); c++) {
            const cell = store.data[`${startCol + c}:${startRow + r}`];
            if (cell) targetIds.push(cell);
          }
        }
        assertWritable(targetIds);
      }
      ensureSnapshot();
      const stats = store.importCsvText(csvText, startCol, startRow);
      mutated = true;
      return `Imported ${stats.rows} row(s) x ${stats.cols} col(s) at [${startCol}:${startRow}].`;
    },

    exportCsv: (selectionOnly = false) => {
      return store.exportCsvText(selectionOnly ? store.currentSelection : null, false);
    },

    open: (dbPath: string) => {
      if (!dbPath || typeof dbPath !== 'string') throw new Error('open(path): ファイルパスを指定してください');
      store.openDatabase(dbPath, false);
      mutated = true;
      skipSnapshot = true;
      return `Opened DB: ${store.db.dbPath}`;
    },

    db: () => `Current DB: ${store.db.dbPath}`,

    snapshot: (label: string) => {
      if (!label) throw new Error('snapshot(label): スナップショット名を指定してください');
      const path = store.db.createSnapshot(label);
      return `Snapshot saved: ${label} (${path})`;
    },

    restore: (label: string) => {
      if (!store.restoreSnapshot(label)) throw new Error(`Snapshot '${label}' not found.`);
      mutated = true;
      skipSnapshot = true;
      return `Restored snapshot: ${label}`;
    },

    snapshots: () => {
      const list = store.db.listSnapshots();
      return list.length === 0 ? 'No snapshots.' : `Snapshots: ${list.join(', ')}`;
    },

    // --- 名前付きレンジ（永続変数） ---
    def: (name: string, rangeExpr?: string, description = '') => {
      if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) {
        throw new Error('def(name, range?): 変数名は英数字とアンダースコアのみ使用できます');
      }
      const expr = rangeExpr ?? store.selectionToA1Range();
      if (!expr) throw new Error('範囲を指定するか、グリッド上でセルを選択してください');
      store.db.saveNamedRange(name, expr, description);
      store.namedRanges[name] = expr;
      mutated = true;
      skipSnapshot = true;
      return `Defined $${name} = ${expr}`;
    },

    undef: (name: string) => {
      const key = name.startsWith('$') ? name.slice(1) : name;
      if (!store.db.deleteNamedRange(key)) throw new Error(`$${key} is not defined.`);
      delete store.namedRanges[key];
      mutated = true;
      skipSnapshot = true;
      return `Removed $${key}`;
    },
    
    defs: () => {
      const entries = store.db.listNamedRanges();
      if (entries.length === 0) return 'No named ranges defined.';
      return entries.map((e) => `$${e.name} = ${e.rangeExpr}${e.description ? ` (${e.description})` : ''}`).join('\n');
    },

    // --- 監査ログ ---
    audit: (limit = 20) => {
      const logs = store.db.getAuditLogs(limit);
      if (logs.length === 0) return 'No audit logs.';
      return logs
        .map((l) => `[${new Date(l.executedAt).toLocaleString()}] ${l.command} -> ${l.summary}`)
        .join('\n');
    },

    help: () =>{
      return COMMAND_REGISTRY.map((c) => `${c.insertText.padEnd(22)} - ${c.description}`).join('\n');
    },

    get $_() {
      return pipeInput;
    },

    // --- パイプライン対応フィルタ・変換・集計・書き込み ---
    filter: (
      arg1: unknown,
      arg2?: (val: any, idx: number) => boolean
    ) => {
      const hasPipe = pipeInput !== undefined && typeof arg1 === 'function';
      const source = hasPipe ? pipeInput : arg1;
      const pred = (hasPipe ? arg1 : arg2) as (val: any, idx: number) => boolean;
      const list = Array.isArray(source)
        ? source
        : typeof source === 'string'
        ? store.resolveTargets(source)
        : [];
      return list.filter((item, idx) => {
        const val = item && typeof item === 'object' && 'value' in item ? item.value : item;
        return pred(val, idx);
      });
    },

    sort: (arg1?: unknown, arg2?: 'asc' | 'desc') => {
      const hasPipe = pipeInput !== undefined && (arg1 === undefined || arg1 === 'asc' || arg1 === 'desc');
      const raw = hasPipe ? pipeInput : arg1 ?? $sel;
      const order = (hasPipe ? arg1 : arg2) ?? 'asc';
      const vals = [...toValues(raw)];
      return vals.sort((a: any, b: any) => {
        if (a === b) return 0;
        const cmp = a > b ? 1 : -1;
        return order === 'desc' ? -cmp : cmp;
      });
    },

    uniq: (target: unknown = pipeInput ?? $sel) => {
      return Array.from(new Set(toValues(target)));
    },

    stat: (target: unknown = pipeInput ?? $sel) => {
      const vals = toValues(target);
      const nums = vals.filter((v): v is number => typeof v === 'number');
      const total = nums.reduce((a, b) => a + b, 0);
      return {
        count: vals.length,
        numericCount: nums.length,
        sum: total,
        avg: nums.length ? Number((total / nums.length).toFixed(4)) : 0,
        min: nums.length ? Math.min(...nums) : null,
        max: nums.length ? Math.max(...nums) : null,
      };
    },

    write: (target: CellTarget, dataArg?: unknown) => {
      const source = dataArg !== undefined ? dataArg : pipeInput;
      if (source === undefined) throw new Error('write(target): 書き込むデータがありません');
      const cells = store.resolveTargets(target);
      if (cells.length === 0) return 'No target cells.';
      assertWritable(cells);
      ensureSnapshot();
      const vals = toValues(source);
      const count = Math.min(cells.length, vals.length);
      for (let i = 0; i < count; i++) {
        applyValueToCell(cells[i]!, vals[i]);
      }
      mutated = true;
      return `Wrote ${count} cell(s).`;
    },

    // --- 読み取り専用ロック・スキーマ検証 ---
    lock: (target: CellTarget = $sel) => {
      const cells = store.resolveTargets(target);
      if (cells.length === 0) return 'No target cells.';
      ensureSnapshot();
      for (const cell of cells) {
        const prev = store.display[cell.id] ?? { cellId: cell.id };
        store.display[cell.id] = { ...prev, locked: true };
      }
      mutated = true;
      return `Locked ${cells.length} cell(s).`;
    },

    unlock: (target: CellTarget = $sel) => {
      const cells = store.resolveTargets(target);
      if (cells.length === 0) return 'No target cells.';
      ensureSnapshot();
      for (const cell of cells) {
        if (store.display[cell.id]) {
          delete store.display[cell.id]!.locked;
        }
      }
      mutated = true;
      return `Unlocked ${cells.length} cell(s).`;
    },

    locks: () => {
      const locked = Object.values(store.display).filter((d) => d.locked);
      return locked.length === 0
        ? 'No locked cells.'
        : `Locked cells (${locked.length}): ${locked.map((d) => d.cellId).join(', ')}`;
    },

    validate: (target: CellTarget = $sel) => {
      const cells = store.resolveTargets(target);
      const invalid: string[] = [];
      for (const c of cells) {
        if (c.value === null || c.value === '') continue;
        const actual = inferType(c.value);
        if (actual !== c.schema.type) {
          invalid.push(`${c.id} (expected ${c.schema.type}, got ${actual}: ${JSON.stringify(c.value)})`);
        }
      }
      return invalid.length === 0
        ? `OK: All ${cells.length} cell(s) match schema.`
        : `Schema mismatches (${invalid.length}):\n${invalid.join('\n')}`;
    },
  };

try {
    const keys = Object.keys(api);
    const stages = splitPipelineStages(cleanCommand);

    let rawResult: unknown = undefined;
    for (let s = 0; s < stages.length; s++) {
      pipeInput = rawResult;
      const currentValues = keys.map((k) => (k === '$_' ? pipeInput : (api as any)[k]));
      let stageCode = stages[s]!;
      if (!stageCode.includes(';') && !stageCode.includes('\n') && !stageCode.startsWith('return ')) {
        stageCode = `return (${stageCode});`;
      }
      const evaluator = new Function(...keys, stageCode);
      rawResult = evaluator(...currentValues);
    }

    const formatted =
      rawResult === undefined
        ? 'undefined'
        : typeof rawResult === 'string'
        ? rawResult
        : inspect(rawResult, { colors: true, depth: 3 });

    return {
      output: formatted.replace(/\r?\n/g, '\r\n') + '\r\n',
      isError: false,
      mutated,
      skipSnapshot,
    };
  } catch (err: any) {
    try {
      const keys = Object.keys(api);
      const values = keys.map((k) => (k === '$_' ? pipeInput : (api as any)[k]));
      const stmtEvaluator = new Function(...keys, cleanCommand);
      const rawResult = stmtEvaluator(...values);
      const formatted =
        rawResult === undefined
          ? 'OK'
          : typeof rawResult === 'string'
          ? rawResult
          : inspect(rawResult, { colors: true, depth: 3 });

      return {
        output: formatted.replace(/\r?\n/g, '\r\n') + '\r\n',
        isError: false,
        mutated,
        skipSnapshot,
      };
    } catch (finalErr: any) {
      return {
        output: `Error: ${finalErr.message}\r\n`,
        isError: true,
        mutated: false,
      };
    }
  }
}