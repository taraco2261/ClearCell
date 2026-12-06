import { Database } from 'bun:sqlite';
import { copyFileSync, existsSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import type {
  AuditLogEntry,
  ChartWidget,
  DataObject,
  DisplayObject,
  HistoryEntry,
  MacroEntry,
  NamedRangeEntry,
} from '../shared/types';

export class ClearCellDB {
  private db: Database;
  public readonly dbPath: string;

  constructor(dbPath = './clearcell.db', options: { autoBackup?: boolean } = { autoBackup: true }) {
    this.dbPath = resolve(dbPath);
    const parentDir = dirname(this.dbPath);
    if (!existsSync(parentDir)) {
      mkdirSync(parentDir, { recursive: true });
    }

    if (options.autoBackup && existsSync(this.dbPath)) {
      this.createAutoBackup();
    }

    this.db = new Database(this.dbPath, { create: true });
    this.db.run('PRAGMA journal_mode = WAL;');
    this.db.run('PRAGMA synchronous = NORMAL;');
    this.db.run('PRAGMA wal_autocheckpoint = 1000;'); // 1000ページ(約4MB)ごとに自動チェックポイント
    this.initSchema();
  }

  public close() {
    try {
      const result = this.db.query('PRAGMA wal_checkpoint(TRUNCATE);').get() as
        | { busy: number; log: number; checkpointed: number }
        | undefined;

      if (result && result.busy !== 0) {
        console.warn(
          `[ClearCellDB:close] WAL checkpoint blocked (busy=${result.busy}, log=${result.log}, checkpointed=${result.checkpointed}) on ${this.dbPath}`
        );
      }
    } catch (error) {
      const err = error as Error & { code?: string; errno?: number };
      console.error(
        `[ClearCellDB:close] Failed to run wal_checkpoint(TRUNCATE) on ${this.dbPath}:`,
        {
          name: err.name,
          code: err.code,
          errno: err.errno,
          message: err.message,
          cause: err.cause,
        }
      );
    } finally {
      try {
        this.db.close();
      } catch (closeErr) {
        console.error(`[ClearCellDB:close] Failed to close Database handle on ${this.dbPath}:`, closeErr);
      }
    }
  }

  private createAutoBackup(maxGenerations = 10) {
    try {
      const dir = join(dirname(this.dbPath), '.clearcell_backups');
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }
      const ext = extname(this.dbPath) || '.db';
      const base = basename(this.dbPath, ext);
      const d = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
      const backupFile = join(dir, `${base}_${stamp}${ext}`);
      copyFileSync(this.dbPath, backupFile);

      // 古いバックアップをローテーション削除
      const files = readdirSync(dir)
        .filter((f) => f.startsWith(`${base}_`) && f.endsWith(ext))
        .sort();
      while (files.length > maxGenerations) {
        const oldest = files.shift();
        if (oldest) unlinkSync(join(dir, oldest));
      }
    } catch (error) {
      const err = error as Error & { code?: string };
      console.warn(`[ClearCellDB:createAutoBackup] Skipped backup for ${this.dbPath}:`, {
        code: err.code,
        message: err.message,
        cause: err.cause,
      });
    }
  }

  public createSnapshot(label: string): string {
    const safeLabel = label.replace(/[^a-zA-Z0-9_-]/g, '_');
    const dir = join(dirname(this.dbPath), '.clearcell_snapshots');
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
    const ext = extname(this.dbPath) || '.db';
    const base = basename(this.dbPath, ext);
    const snapPath = join(dir, `${base}__${safeLabel}${ext}`);
    if (existsSync(snapPath)) {
      unlinkSync(snapPath);
    }
    // SQLite標準のVACUUM INTOで整合性の取れた単一DBコピーを出力
    const escapedPath = snapPath.replace(/'/g, "''");
    this.db.run(`VACUUM INTO '${escapedPath}';`);
    return snapPath;
  }

  public listSnapshots(): string[] {
    const dir = join(dirname(this.dbPath), '.clearcell_snapshots');
    if (!existsSync(dir)) return [];
    const ext = extname(this.dbPath) || '.db';
    const base = basename(this.dbPath, ext);
    const prefix = `${base}__`;
    return readdirSync(dir)
      .filter((f) => f.startsWith(prefix) && f.endsWith(ext))
      .map((f) => f.slice(prefix.length, -ext.length));
  }

  public getSnapshotPath(label: string): string | null {
    const safeLabel = label.replace(/[^a-zA-Z0-9_-]/g, '_');
    const dir = join(dirname(this.dbPath), '.clearcell_snapshots');
    const ext = extname(this.dbPath) || '.db';
    const base = basename(this.dbPath, ext);
    const snapPath = join(dir, `${base}__${safeLabel}${ext}`);
    return existsSync(snapPath) ? snapPath : null;
  }

  private initSchema() {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS data_cells (
        id TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        schema_json TEXT NOT NULL,
        reactive_macro TEXT,
        updated_at INTEGER NOT NULL
      );
    `);

    try {
      this.db.run('ALTER TABLE data_cells ADD COLUMN reactive_macro TEXT;');
    } catch {
      // 既存時はスキップ
    }

    this.db.run(`
      CREATE TABLE IF NOT EXISTS display_cells (
        cell_id TEXT PRIMARY KEY,
        props_json TEXT NOT NULL
      );
    `);

    this.db.run(`
      CREATE TABLE IF NOT EXISTS dashboard_widgets (
        id TEXT PRIMARY KEY,
        config_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `);

    this.db.run(`
      CREATE TABLE IF NOT EXISTS command_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        command TEXT NOT NULL,
        executed_at INTEGER NOT NULL
      );
    `);

    this.db.run(`
      CREATE TABLE IF NOT EXISTS macros (
        name TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        description TEXT,
        updated_at INTEGER NOT NULL
      );
    `);

    this.db.run(`
      CREATE TABLE IF NOT EXISTS named_ranges (
        name TEXT PRIMARY KEY,
        range_expr TEXT NOT NULL,
        description TEXT,
        updated_at INTEGER NOT NULL
      );
    `);

    this.db.run(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        command TEXT NOT NULL,
        summary TEXT NOT NULL,
        executed_at INTEGER NOT NULL
      );
    `);
  }

  public loadAll(): {
    data: Record<string, DataObject>;
    display: Record<string, DisplayObject>;
    charts: ChartWidget[];
    namedRanges: NamedRangeEntry[];
  } {
    const data: Record<string, DataObject> = {};
    const display: Record<string, DisplayObject> = {};

    const dataRows = this.db
      .query('SELECT id, value_json, schema_json, reactive_macro, updated_at FROM data_cells')
      .all() as {
      id: string;
      value_json: string;
      schema_json: string;
      reactive_macro: string | null;
      updated_at: number;
    }[];

    for (const row of dataRows) {
      data[row.id] = {
        id: row.id,
        value: JSON.parse(row.value_json),
        schema: JSON.parse(row.schema_json),
        updatedAt: row.updated_at ?? Date.now(),
        ...(row.reactive_macro ? { reactiveMacro: row.reactive_macro } : {}),
      };
    }

    const dispRows = this.db
      .query('SELECT cell_id, props_json FROM display_cells')
      .all() as { cell_id: string; props_json: string }[];

    for (const row of dispRows) {
      display[row.cell_id] = {
        cellId: row.cell_id,
        ...JSON.parse(row.props_json),
      };
    }

    const chartRows = this.db
      .query('SELECT config_json FROM dashboard_widgets ORDER BY created_at ASC')
      .all() as { config_json: string }[];

    const charts = chartRows.map((r) => JSON.parse(r.config_json) as ChartWidget);
    const namedRanges = this.listNamedRanges();

    return { data, display, charts, namedRanges };
  }

  public saveAll(
    dataStore: Record<string, DataObject>,
    displayStore: Record<string, DisplayObject>
  ) {
    const upsertData = this.db.prepare(`
      INSERT INTO data_cells (id, value_json, schema_json, reactive_macro, updated_at)
      VALUES ($id, $value, $schema, $reactive, $updatedAt)
      ON CONFLICT(id) DO UPDATE SET
        value_json = excluded.value_json,
        schema_json = excluded.schema_json,
        reactive_macro = excluded.reactive_macro,
        updated_at = excluded.updated_at;
    `);

    const upsertDisplay = this.db.prepare(`
      INSERT INTO display_cells (cell_id, props_json)
      VALUES ($id, $props)
      ON CONFLICT(cell_id) DO UPDATE SET
        props_json = excluded.props_json;
    `);

    const transaction = this.db.transaction(() => {
      this.db.run('DELETE FROM data_cells;');
      this.db.run('DELETE FROM display_cells;');

      for (const cell of Object.values(dataStore)) {
        if (cell.value === null && !cell.schema.unit && !cell.reactiveMacro) continue;
        upsertData.run({
          $id: cell.id,
          $value: JSON.stringify(cell.value),
          $schema: JSON.stringify(cell.schema),
          $reactive: cell.reactiveMacro ?? null,
          $updatedAt: cell.updatedAt,
        });
      }

      for (const disp of Object.values(displayStore)) {
        const { cellId, ...rest } = disp;
        upsertDisplay.run({
          $id: cellId,
          $props: JSON.stringify(rest),
        });
      }
    });

    transaction();
    try {
      this.db.run('PRAGMA wal_checkpoint(PASSIVE);');
    } catch (error) {
      console.warn(`[ClearCellDB:saveAll] Passive WAL checkpoint warning on ${this.dbPath}:`, error);
    }
  }

  // --- 名前付きレンジ（永続変数） ---
  public saveNamedRange(name: string, rangeExpr: string, description = '') {
    this.db
      .prepare(`
        INSERT INTO named_ranges (name, range_expr, description, updated_at)
        VALUES ($name, $expr, $desc, $now)
        ON CONFLICT(name) DO UPDATE SET
          range_expr = excluded.range_expr,
          description = excluded.description,
          updated_at = excluded.updated_at;
      `)
      .run({ $name: name, $expr: rangeExpr, $desc: description, $now: Date.now() });
  }

  public listNamedRanges(): NamedRangeEntry[] {
    return this.db
      .query(
        'SELECT name, range_expr as rangeExpr, description, updated_at as updatedAt FROM named_ranges ORDER BY name ASC'
      )
      .all() as NamedRangeEntry[];
  }

  public deleteNamedRange(name: string): boolean {
    const res = this.db.prepare('DELETE FROM named_ranges WHERE name = $name').run({ $name: name });
    return res.changes > 0;
  }

  // --- 監査ログ ---
  public appendAuditLog(command: string, summary: string) {
    this.db
      .prepare('INSERT INTO audit_logs (command, summary, executed_at) VALUES ($cmd, $sum, $now)')
      .run({ $cmd: command, $sum: summary, $now: Date.now() });
  }

  public getAuditLogs(limit = 30): AuditLogEntry[] {
    const rows = this.db
      .query(
        'SELECT id, command, summary, executed_at as executedAt FROM audit_logs ORDER BY id DESC LIMIT $limit'
      )
      .all({ $limit: limit }) as AuditLogEntry[];
    return rows.reverse();
  }

  // --- チャート / 履歴 / マクロ（既存メソッド） ---
  public saveChart(widget: ChartWidget) {
    this.db
      .prepare(`
        INSERT INTO dashboard_widgets (id, config_json, created_at)
        VALUES ($id, $config, $now)
        ON CONFLICT(id) DO UPDATE SET
          config_json = excluded.config_json;
      `)
      .run({
        $id: widget.id,
        $config: JSON.stringify(widget),
        $now: Date.now(),
      });
  }

  public deleteChart(idOrTitle: string): boolean {
    const all = this.loadAll().charts;
    const target = all.find((c) => c.id === idOrTitle || c.title === idOrTitle);
    if (!target) return false;
    const res = this.db.prepare('DELETE FROM dashboard_widgets WHERE id = $id').run({ $id: target.id });
    return res.changes > 0;
  }

  public clearCharts() {
    this.db.run('DELETE FROM dashboard_widgets;');
  }

  public appendHistory(command: string) {
    this.db
      .prepare('INSERT INTO command_history (command, executed_at) VALUES ($cmd, $now)')
      .run({ $cmd: command, $now: Date.now() });
  }

  public getRecentHistory(limit = 30): HistoryEntry[] {
    const rows = this.db
      .query(
        'SELECT id, command, executed_at as executedAt FROM command_history ORDER BY id DESC LIMIT $limit'
      )
      .all({ $limit: limit }) as HistoryEntry[];
    return rows.reverse();
  }

  public getHistoryByIds(ids: number[]): HistoryEntry[] {
    if (ids.length === 0) return [];
    const placeholders = ids.map(() => '?').join(',');
    const rows = this.db
      .query(
        `SELECT id, command, executed_at as executedAt FROM command_history WHERE id IN (${placeholders})`
      )
      .all(...ids) as HistoryEntry[];
    const map = new Map(rows.map((r) => [r.id, r]));
    return ids.map((id) => map.get(id)).filter((r): r is HistoryEntry => Boolean(r));
  }

  public saveMacro(name: string, code: string, description = '') {
    this.db
      .prepare(`
        INSERT INTO macros (name, code, description, updated_at)
        VALUES ($name, $code, $desc, $now)
        ON CONFLICT(name) DO UPDATE SET
          code = excluded.code,
          description = excluded.description,
          updated_at = excluded.updated_at;
      `)
      .run({ $name: name, $code: code, $desc: description, $now: Date.now() });
  }

  public getMacro(name: string): MacroEntry | null {
    return (
      (this.db
        .query('SELECT name, code, description, updated_at as updatedAt FROM macros WHERE name = $name')
        .get({ $name: name }) as MacroEntry | null) ?? null
    );
  }

  public listMacros(): MacroEntry[] {
    return this.db
      .query('SELECT name, code, description, updated_at as updatedAt FROM macros ORDER BY name ASC')
      .all() as MacroEntry[];
  }

  public deleteMacro(name: string): boolean {
    const res = this.db.prepare('DELETE FROM macros WHERE name = $name').run({ $name: name });
    return res.changes > 0;
  }
}