export interface CellCoord {
  col: number;
  row: number;
}

export interface CellRange {
  start: CellCoord;
  end: CellCoord;
}

export interface DataObject<T = unknown> {
  id: string; // "col:row" 形式
  value: T;
  schema: {
    type: 'number' | 'string' | 'boolean' | 'date' | 'json';
    unit?: string;
  };
  reactiveMacro?: string;
  updatedAt: number;
}

export interface DisplayObject {
  cellId: string;
  format?: string;
  bgColor?: string;
  textColor?: string;
  styleRule?: string;
  locked?: boolean;
}

export interface ChartWidget {
  id: string;
  title: string;
  type: 'bar' | 'line' | 'kpi';
  labelRange?: string;
  valueRange: string;
}

export interface HistoryEntry {
  id: number;
  command: string;
  executedAt: number;
}

export interface MacroEntry {
  name: string;
  code: string;
  description?: string;
  updatedAt: number;
}

export interface NamedRangeEntry {
  name: string;
  rangeExpr: string;
  description?: string;
  updatedAt: number;
}

export interface AuditLogEntry {
  id: number;
  command: string;
  summary: string;
  executedAt: number;
}

export type ClientMessage =
  | { type: 'SELECT_RANGE'; range: CellRange | null }
  | { type: 'EXEC_COMMAND'; command: string }
  | { type: 'USER_EDIT_CELL'; id: string; rawValue: string }
  | { type: 'IMPORT_CSV'; csvText: string; startCoord?: CellCoord };

export type ServerMessage =
  | {
      type: 'SYNC_STATE';
      dbPath: string;
      data: Record<string, DataObject>;
      display: Record<string, DisplayObject>;
      charts?: ChartWidget[];
      namedRanges?: Record<string, string>;
      history?: string[];
      canUndo?: boolean;
      canRedo?: boolean;
    }
  | { type: 'TERM_OUTPUT'; text: string; isError?: boolean };