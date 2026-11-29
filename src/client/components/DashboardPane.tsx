import React, { useMemo } from 'react';
import type { CellRange, ChartWidget, DataObject } from '../../shared/types';

interface DashboardPaneProps {
  dataStore: Record<string, DataObject>;
  charts: ChartWidget[];
  selectedRange: CellRange | null;
}

// "A2" や "B2:B5" のような範囲文字列を DataObject[] に展開する
function resolveRange(rangeStr: string, dataStore: Record<string, DataObject>): DataObject[] {
  const parseRef = (ref: string): { col: number; row: number } | null => {
    if (ref.includes(':')) {
      const [c, r] = ref.split(':');
      return { col: Number(c), row: Number(r) };
    }
    const match = ref.trim().toUpperCase().match(/^([A-Z]+)(\d+)$/);
    if (!match) return null;
    const letters = match[1]!;
    const row = parseInt(match[2]!, 10) - 1;
    let col = 0;
    for (let i = 0; i < letters.length; i++) {
      col = col * 26 + (letters.charCodeAt(i) - 64);
    }
    return { col: col - 1, row };
  };

  const parts = rangeStr.split(':');
  // "0:1" 形式（単一セル）か "A1:B3" 形式かを判別
  const isRawId = /^\d+:\d+$/.test(rangeStr.trim());
  const start = parseRef(isRawId ? rangeStr : parts[0]!);
  const end = isRawId ? start : parts[1] ? parseRef(parts[1]) : start;

  if (!start || !end) return [];

  const minCol = Math.min(start.col, end.col);
  const maxCol = Math.max(start.col, end.col);
  const minRow = Math.min(start.row, end.row);
  const maxRow = Math.max(start.row, end.row);

  const result: DataObject[] = [];
  for (let r = minRow; r <= maxRow; r++) {
    for (let c = minCol; c <= maxCol; c++) {
      const id = `${c}:${r}`;
      result.push(dataStore[id] ?? { id, value: null, schema: { type: 'string' } });
    }
  }
  return result;
}

export const DashboardPane: React.FC<DashboardPaneProps> = ({
  dataStore,
  charts,
  selectedRange,
}) => {
  // 現在の選択範囲のリアルタイム統計
  const liveStats = useMemo(() => {
    if (!selectedRange) return null;
    const { start, end } = selectedRange;
    if (start.col === end.col && start.row === end.row) return null;

    const minCol = Math.min(start.col, end.col);
    const maxCol = Math.max(start.col, end.col);
    const minRow = Math.min(start.row, end.row);
    const maxRow = Math.max(start.row, end.row);

    const nums: number[] = [];
    for (let r = minRow; r <= maxRow; r++) {
      for (let c = minCol; c <= maxCol; c++) {
        const cell = dataStore[`${c}:${r}`];
        if (cell && typeof cell.value === 'number') {
          nums.push(cell.value);
        }
      }
    }
    if (nums.length === 0) return null;
    const sum = nums.reduce((a, b) => a + b, 0);
    return {
      count: nums.length,
      sum,
      avg: sum / nums.length,
      min: Math.min(...nums),
      max: Math.max(...nums),
    };
  }, [selectedRange, dataStore]);

  return (
    <div
      style={{
        height: '100%',
        overflowY: 'auto',
        padding: '14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
      }}
    >
      <div style={{ fontSize: '12px', fontWeight: 'bold', color: '#94a3b8', letterSpacing: '0.05em' }}>
        DASHBOARD VIEW
      </div>

      {/* 選択範囲のクイックライブ集計 */}
      {liveStats && (
        <div
          style={{
            backgroundColor: '#1e293b',
            border: '1px solid #334155',
            borderRadius: '6px',
            padding: '10px 12px',
            fontSize: '12px',
          }}
        >
          <div style={{ color: '#38bdf8', fontWeight: 'bold', marginBottom: '6px' }}>
            Selection Quick Stats ({liveStats.count} nums)
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px', color: '#e2e8f0' }}>
            <div>Sum: <b>{liveStats.sum.toLocaleString()}</b></div>
            <div>Avg: <b>{liveStats.avg.toLocaleString(undefined, { maximumFractionDigits: 1 })}</b></div>
            <div>Min: <b>{liveStats.min.toLocaleString()}</b></div>
            <div>Max: <b>{liveStats.max.toLocaleString()}</b></div>
          </div>
        </div>
      )}

      {/* 登録済みチャート・KPIウィジェット */}
      {charts.length === 0 ? (
        <div
          style={{
            flex: 1,
            border: '1px dashed #334155',
            borderRadius: '6px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#64748b',
            fontSize: '12px',
            textAlign: 'center',
            padding: '16px',
            gap: '8px',
          }}
        >
          <div>No widgets yet.</div>
          <div style={{ fontSize: '11px', color: '#475569', fontFamily: 'monospace' }}>
            chart("費用", "bar", "A2:A3", "B2:B3")<br />
            kpi("合計", "B4")
          </div>
        </div>
      ) : (
        charts.map((widget) => {
          const valCells = resolveRange(widget.valueRange, dataStore);
          const labelCells = widget.labelRange ? resolveRange(widget.labelRange, dataStore) : [];

          // KPI カード表示
          if (widget.type === 'kpi') {
            const first = valCells[0];
            const displayVal =
              typeof first?.value === 'number'
                ? `${first.value.toLocaleString()}${first.schema.unit ? ` ${first.schema.unit}` : ''}`
                : String(first?.value ?? '-');

            return (
              <div
                key={widget.id}
                style={{
                  backgroundColor: '#1e293b',
                  border: '1px solid #334155',
                  borderRadius: '6px',
                  padding: '12px 14px',
                }}
              >
                <div style={{ fontSize: '11px', color: '#94a3b8', marginBottom: '4px' }}>
                  {widget.title} <span style={{ color: '#475569' }}>({widget.valueRange})</span>
                </div>
                <div style={{ fontSize: '22px', fontWeight: 'bold', color: '#38bdf8' }}>
                  {displayVal}
                </div>
              </div>
            );
          }

          // Bar / Line チャート用データ整形
          const points = valCells.map((cell, i) => ({
            label: String(labelCells[i]?.value ?? `#${i + 1}`),
            value: typeof cell.value === 'number' ? cell.value : 0,
          }));
          const maxVal = Math.max(1, ...points.map((p) => p.value));

          return (
            <div
              key={widget.id}
              style={{
                backgroundColor: '#1e293b',
                border: '1px solid #334155',
                borderRadius: '6px',
                padding: '12px',
              }}
            >
              <div style={{ fontSize: '12px', fontWeight: 'bold', color: '#e2e8f0', marginBottom: '10px' }}>
                {widget.title}
              </div>

              {widget.type === 'bar' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {points.map((pt, idx) => {
                    const pct = Math.max(2, Math.round((pt.value / maxVal) * 100));
                    return (
                      <div key={idx} style={{ fontSize: '11px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '2px', color: '#cbd5e1' }}>
                          <span>{pt.label}</span>
                          <span style={{ fontFamily: 'monospace' }}>{pt.value.toLocaleString()}</span>
                        </div>
                        <div style={{ width: '100%', height: '8px', backgroundColor: '#0f172a', borderRadius: '4px', overflow: 'hidden' }}>
                          <div
                            style={{
                              width: `${pct}%`,
                              height: '100%',
                              backgroundColor: '#38bdf8',
                              borderRadius: '4px',
                              transition: 'width 0.25s ease',
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                // SVG 折れ線グラフ
                <svg viewBox="0 0 240 100" style={{ width: '100%', height: '100px', overflow: 'visible' }}>
                  <polyline
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="2.5"
                    points={points
                      .map((pt, idx) => {
                        const x = points.length === 1 ? 120 : (idx / (points.length - 1)) * 220 + 10;
                        const y = 85 - (pt.value / maxVal) * 70;
                        return `${x},${y}`;
                      })
                      .join(' ')}
                  />
                  {points.map((pt, idx) => {
                    const x = points.length === 1 ? 120 : (idx / (points.length - 1)) * 220 + 10;
                    const y = 85 - (pt.value / maxVal) * 70;
                    return (
                      <g key={idx}>
                        <circle cx={x} cy={y} r="3.5" fill="#0ea5e9" />
                        <text x={x} y="98" fontSize="8" fill="#94a3b8" textAnchor="middle">
                          {pt.label.slice(0, 6)}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              )}
            </div>
          );
        })
      )}
    </div>
  );
};