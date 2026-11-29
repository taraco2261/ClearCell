import { Database } from 'bun:sqlite';
import type { ChartWidget, DataObject, DisplayObject, HistoryEntry, MacroEntry } from '../shared/types';

export class ClearCellDB {
  private db: Database;

  constructor(dbPath = './clearcell.db') {
    this.db = new Database(dbPath, { create: true });
    this.db.run('PRAGMA journal_mode = WAL;');
    this.initSchema();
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
  }

  public loadAll(): {
    data: Record<string, DataObject>;
    display: Record<string, DisplayObject>;
    charts: ChartWidget[];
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

    return { data, display, charts };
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
  }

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