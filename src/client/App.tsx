import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DataGridPane } from './components/DataGridPane';
import { TerminalPane } from './components/TerminalPane';
import { DashboardPane } from './components/DashboardPane';
import { ToolbarPane } from './components/ToolbarPane';
import { serializeRFC4180 } from '../shared/csv';
import type {
  CellRange,
  ChartWidget,
  ClientMessage,
  DataObject,
  DisplayObject,
  ServerMessage,
} from '../shared/types';

export default function App() {
  const [dataStore, setDataStore] = useState<Record<string, DataObject>>({});
  const [displayStore, setDisplayStore] = useState<Record<string, DisplayObject>>({});
  const [charts, setCharts] = useState<ChartWidget[]>([]);
  const [initialHistory, setInitialHistory] = useState<string[]>([]);
  const [selectedRange, setSelectedRange] = useState<CellRange | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [connected, setConnected] = useState(false);
  const [termOutput, setTermOutput] = useState<{
    id: number;
    text: string;
    isError?: boolean;
  } | null>(null);

  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    const ws = new WebSocket(wsUrl);

    ws.onopen = () => setConnected(true);
    ws.onclose = () => setConnected(false);

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data) as ServerMessage;
      if (msg.type === 'SYNC_STATE') {
        setDataStore(msg.data);
        setDisplayStore(msg.display);
        if (msg.charts) setCharts(msg.charts);
        if (msg.history) setInitialHistory(msg.history);
        if (typeof msg.canUndo === 'boolean') setCanUndo(msg.canUndo);
        if (typeof msg.canRedo === 'boolean') setCanRedo(msg.canRedo);
      } else if (msg.type === 'TERM_OUTPUT') {
        setTermOutput({
          id: Date.now() + Math.random(),
          text: msg.text,
          isError: msg.isError,
        });
      }
    };

    wsRef.current = ws;
    return () => ws.close();
  }, []);

  const sendMessage = useCallback((msg: ClientMessage) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  const handleSelectRange = useCallback(
    (range: CellRange | null) => {
      setSelectedRange(range);
      sendMessage({ type: 'SELECT_RANGE', range });
    },
    [sendMessage]
  );

  const handleEditCell = useCallback(
    (id: string, rawValue: string) => {
      sendMessage({ type: 'USER_EDIT_CELL', id, rawValue });
    },
    [sendMessage]
  );

  const handleCommand = useCallback(
    (command: string) => {
      sendMessage({ type: 'EXEC_COMMAND', command });
    },
    [sendMessage]
  );

  const handleImportCsv = useCallback(
    (csvText: string) => {
      sendMessage({
        type: 'IMPORT_CSV',
        csvText,
        startCoord: selectedRange?.start,
      });
    },
    [sendMessage, selectedRange]
  );

  const handleExportCsv = useCallback(() => {
    let minCol = 0;
    let maxCol = 0;
    let minRow = 0;
    let maxRow = 0;

    // 複数セル選択時はその範囲のみ、単一セル選択または未選択時はシート全体を出力
    const isMultiSelection =
      selectedRange &&
      (selectedRange.start.col !== selectedRange.end.col ||
        selectedRange.start.row !== selectedRange.end.row);

    if (isMultiSelection && selectedRange) {
      minCol = Math.min(selectedRange.start.col, selectedRange.end.col);
      maxCol = Math.max(selectedRange.start.col, selectedRange.end.col);
      minRow = Math.min(selectedRange.start.row, selectedRange.end.row);
      maxRow = Math.max(selectedRange.start.row, selectedRange.end.row);
    } else {
      const ids = Object.keys(dataStore).filter((id) => {
        const v = dataStore[id]?.value;
        return v !== null && v !== undefined && v !== '';
      });
      if (ids.length === 0) return;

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
        rowArr.push(dataStore[`${c}:${r}`]?.value ?? '');
      }
      grid.push(rowArr);
    }

    const csvStr = serializeRFC4180(grid, true); // UTF-8 BOM付き
    const blob = new Blob([csvStr], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    a.href = url;
    a.download = `clearcell_${stamp}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [dataStore, selectedRange]);

  const activeCellInfo = useMemo(() => {
    if (!selectedRange) return null;
    const { start, end } = selectedRange;
    if (start.col === end.col && start.row === end.row) {
      const id = `${start.col}:${start.row}`;
      const cell = dataStore[id];
      if (!cell) return `[${id}] (empty)`;
      const reactiveBadge = cell.reactiveMacro ? ` ⚡Reactive(${cell.reactiveMacro})` : '';
      return `[${id}] type:${cell.schema.type}${cell.schema.unit ? ` (${cell.schema.unit})` : ''}${reactiveBadge}`;
    }
    return `Range: [${start.col},${start.row}] -> [${end.col},${end.row}]`;
  }, [selectedRange, dataStore]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
      <div
        style={{
          height: '36px',
          backgroundColor: '#1e293b',
          borderBottom: '1px solid #334155',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 16px',
          fontSize: '13px',
        }}
      >
        <div style={{ fontWeight: 'bold', color: '#38bdf8' }}>ClearCell</div>
        <div style={{ color: '#cbd5e1', fontFamily: 'monospace' }}>
          {activeCellInfo ?? 'No Selection'}
        </div>
        <div style={{ color: connected ? '#4ade80' : '#f87171' }}>
          {connected ? '● Connected' : '○ Disconnected'}
        </div>
      </div>

      <ToolbarPane
        hasSelection={selectedRange !== null}
        canUndo={canUndo}
        canRedo={canRedo}
        onExecCommand={handleCommand}
        onImportCsv={handleImportCsv}
        onExportCsv={handleExportCsv}
      />

      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
        <div style={{ flex: 3, height: '100%' }}>
          <DataGridPane
            dataStore={dataStore}
            displayStore={displayStore}
            onSelectRange={handleSelectRange}
            onEditCell={handleEditCell}
          />
        </div>
        <div
          style={{
            flex: 1,
            minWidth: '280px',
            borderLeft: '1px solid #334155',
            backgroundColor: '#0f172a',
            height: '100%',
            overflow: 'hidden',
          }}
        >
          <DashboardPane
            dataStore={dataStore}
            charts={charts}
            selectedRange={selectedRange}
          />
        </div>
      </div>

      <div style={{ height: '220px', borderTop: '1px solid #334155' }}>
        <TerminalPane
          onCommand={handleCommand}
          outputStream={termOutput}
          initialHistory={initialHistory}
        />
      </div>
    </div>
  );
}