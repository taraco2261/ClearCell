import { copyFileSync } from 'node:fs';
import type { CellRange, ChartWidget, DataObject, DisplayObject } from '../shared/types';
import { parseCsvCellValue, parseRFC4180, serializeRFC4180 } from '../shared/csv';
import { ClearCellDB } from './db';

interface StateSnapshot {
  data: Record<string, DataObject>;
  display: Record<string, DisplayObject>;
}

export type CellTarget = string | DataObject | DataObject[];

export class ClearCellStore {
  public db!: ClearCellDB;
  public data: Record<string, DataObject> = {};
  public display: Record<string, DisplayObject> = {};
  public charts: ChartWidget[] = [];
  public namedRanges: Record<string, string> = {};
  public currentSelection: CellRange | null = null;

  private undoStack: StateSnapshot[] = [];
  private redoStack: StateSnapshot[] = [];
  private readonly MAX_UNDO = 20;

  constructor(dbPath = './clearcell.db') {
    this.openDatabase(dbPath, true);
  }

  public openDatabase(dbPath: string, seedIfEmpty = false) {
    if (this.db) {
      this.db.close();
    }
    this.db = new ClearCellDB(dbPath);
    this.undoStack = [];
    this.redoStack = [];
    this.currentSelection = null;

    const loaded = this.db.loadAll();
    this.namedRanges = Object.fromEntries(loaded.namedRanges.map((n) => [n.name, n.rangeExpr]));

    if (seedIfEmpty && Object.keys(loaded.data).length === 0) {
      const now = Date.now();
      this.data = {
        '0:0': { id: '0:0', value: '項目', schema: { type: 'string' }, updatedAt: now },
        '1:0': { id: '1:0', value: '金額', schema: { type: 'string' }, updatedAt: now },
        '0:1': { id: '0:1', value: 'サーバー代', schema: { type: 'string' }, updatedAt: now },
        '1:1': { id: '1:1', value: 1200, schema: { type: 'number', unit: 'JPY' }, updatedAt: now },
        '0:2': { id: '0:2', value: 'ドメイン代', schema: { type: 'string' }, updatedAt: now },
        '1:2': { id: '1:2', value: 1500, schema: { type: 'number', unit: 'JPY' }, updatedAt: now },
      };
      this.display = {
        '0:0': { cellId: '0:0', bgColor: '#2d3748', textColor: '#ffffff' },
        '1:0': { cellId: '1:0', bgColor: '#2d3748', textColor: '#ffffff' },
      };
      this.charts = [];
      this.persist();
    } else {
      this.data = loaded.data;
      this.display = loaded.display;
      this.charts = loaded.charts;
    }
  }

  public restoreSnapshot(label: string): boolean {
    const snapPath = this.db.getSnapshotPath(label);
    if (!snapPath) return false;
    const currentPath = this.db.dbPath;
    this.db.close();
    copyFileSync(snapPath, currentPath);
    this.openDatabase(currentPath, false);
    return true;
  }

  public get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  public pushSnapshot() {
    const snap: StateSnapshot = {
      data: structuredClone(this.data),
      display: structuredClone(this.display),
    };
    this.undoStack.push(snap);
    if (this.undoStack.length > this.MAX_UNDO) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  public undo(): boolean {
    const prev = this.undoStack.pop();
    if (!prev) return false;
    this.redoStack.push({
      data: structuredClone(this.data),
      display: structuredClone(this.display),
    });
    this.data = prev.data;
    this.display = prev.display;
    this.persist();
    return true;
  }

  public redo(): boolean {
    const next = this.redoStack.pop();
    if (!next) return false;
    this.undoStack.push({
      data: structuredClone(this.data),
      display: structuredClone(this.display),
    });
    this.data = next.data;
    this.display = next.display;
    this.persist();
    return true;
  }

  public persist() {
    this.db.saveAll(this.data, this.display);
  }

  public normalizeId(ref: string): string {
    if (ref.includes(':')) return ref.trim();
    const match = ref.trim().toUpperCase().match(/^([A-Z]+)(\d+)$/);
    if (!match) return ref.trim();

    const letters = match[1]!;
    const rowNum = parseInt(match[2]!, 10) - 1;
    let colNum = 0;
    for (let i = 0; i < letters.length; i++) {
      colNum = colNum * 26 + (letters.charCodeAt(i) - 64);
    }
    return `${colNum - 1}:${rowNum}`;
  }

  public selectionToA1Range(): string | null {
    if (!this.currentSelection) return null;
    const toColLetters = (c: number) => {
      let n = c + 1;
      let s = '';
      while (n > 0) {
        const rem = (n - 1) % 26;
        s = String.fromCharCode(65 + rem) + s;
        n = Math.floor((n - 1) / 26);
      }
      return s;
    };
    const { start, end } = this.currentSelection;
    const c1 = Math.min(start.col, end.col);
    const c2 = Math.max(start.col, end.col);
    const r1 = Math.min(start.row, end.row) + 1;
    const r2 = Math.max(start.row, end.row) + 1;
    return c1 === c2 && r1 === r2
      ? `${toColLetters(c1)}${r1}`
      : `${toColLetters(c1)}${r1}:${toColLetters(c2)}${r2}`;
  }

  public resolveTargets(target: CellTarget): DataObject[] {
    if (Array.isArray(target)) {
      return target;
    }
    if (typeof target === 'object' && target !== null && 'id' in target) {
      return [target];
    }
    if (typeof target === 'string') {
      let trimmed = target.trim();

      // 永続変数（$name または name）の解決
      const varKey = trimmed.startsWith('$') ? trimmed.slice(1) : trimmed;
      if (this.namedRanges[varKey]) {
        trimmed = this.namedRanges[varKey]!;
      }

      // "A1:B10" 形式の範囲指定を "c1:r1:c2:r2" へ変換
      const a1RangeMatch = trimmed.match(/^([A-Za-z]+\d+):([A-Za-z]+\d+)$/);
      if (a1RangeMatch) {
        const startId = this.normalizeId(a1RangeMatch[1]!);
        const endId = this.normalizeId(a1RangeMatch[2]!);
        trimmed = `${startId}:${endId}`;
      }

      const rangeParts = trimmed.split(':');
      if (rangeParts.length === 4) {
        const c1 = Number(rangeParts[0]);
        const r1 = Number(rangeParts[1]);
        const c2 = Number(rangeParts[2]);
        const r2 = Number(rangeParts[3]);
        const cells: DataObject[] = [];
        for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) {
          for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) {
            cells.push(this.getOrCreateCell(`${c}:${r}`));
          }
        }
        return cells;
      }
      const id = this.normalizeId(trimmed);
      return [this.getOrCreateCell(id)];
    }
    return [];
  }

  public getOrCreateCell(id: string): DataObject {
    if (!this.data[id]) {
      this.data[id] = {
        id,
        value: null,
        schema: { type: 'string' },
        updatedAt: Date.now(),
      };
    }
    return this.data[id]!;
  }

  public getSelectedCells(): DataObject[] {
    if (!this.currentSelection) return [];
    const { start, end } = this.currentSelection;
    const minCol = Math.min(start.col, end.col);
    const maxCol = Math.max(start.col, end.col);
    const minRow = Math.min(start.row, end.row);
    const maxRow = Math.max(start.row, end.row);

    const cells: DataObject[] = [];
    for (let r = minRow; r <= maxRow; r++) {
      for (let c = minCol; c <= maxCol; c++) {
        cells.push(this.getOrCreateCell(`${c}:${r}`));
      }
    }
    return cells;
  }

  // --- CSV インポート（型推論付きでグリッドへ展開） ---
  public importCsvText(csvText: string, startCol = 0, startRow = 0): { rows: number; cols: number } {
    const matrix = parseRFC4180(csvText);
    if (matrix.length === 0) return { rows: 0, cols: 0 };

    const now = Date.now();
    let maxCols = 0;

    for (let r = 0; r < matrix.length; r++) {
      const row = matrix[r]!;
      if (row.length > maxCols) maxCols = row.length;

      for (let c = 0; c < row.length; c++) {
        const rawVal = row[c]!;
        const id = `${startCol + c}:${startRow + r}`;
        const parsed = parseCsvCellValue(rawVal);

        if (parsed.value === null) {
          delete this.data[id];
        } else {
          const prev = this.data[id];
          this.data[id] = {
            id,
            value: parsed.value,
            schema: {
              type: parsed.type,
              unit: prev?.schema.unit,
            },
            updatedAt: now,
            ...(prev?.reactiveMacro ? { reactiveMacro: prev.reactiveMacro } : {}),
          };
        }
      }
    }

    return { rows: matrix.length, cols: maxCols };
  }

  // --- CSV エクスポート（指定範囲、またはデータが存在するバウンディングボックス全体） ---
  public exportCsvText(range?: CellRange | null, withBom = true): string {
    let minCol = 0;
    let maxCol = 0;
    let minRow = 0;
    let maxRow = 0;

    if (range) {
      minCol = Math.min(range.start.col, range.end.col);
      maxCol = Math.max(range.start.col, range.end.col);
      minRow = Math.min(range.start.row, range.end.row);
      maxRow = Math.max(range.start.row, range.end.row);
    } else {
      const ids = Object.keys(this.data).filter((id) => {
        const v = this.data[id]?.value;
        return v !== null && v !== undefined && v !== '';
      });
      if (ids.length === 0) return withBom ? '\uFEFF' : '';

      minCol = Infinity;
      minRow = Infinity;
      maxCol = -Infinity;
      maxRow = -Infinity;

      for (const id of ids) {
        const [cStr, rStr] = id.split(':');
        const c = Number(cStr);
        const r = Number(rStr);
        if (c < minCol) minCol = c;
        if (c > maxCol) maxCol = c;
        if (r < minRow) minRow = r;
        if (r > maxRow) maxRow = r;
      }
    }

    const grid: unknown[][] = [];
    for (let r = minRow; r <= maxRow; r++) {
      const rowArr: unknown[] = [];
      for (let c = minCol; c <= maxCol; c++) {
        rowArr.push(this.data[`${c}:${r}`]?.value ?? '');
      }
      grid.push(rowArr);
    }

    return serializeRFC4180(grid, withBom);
  }
}