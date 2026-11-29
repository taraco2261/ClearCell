import React, { useRef } from 'react';

interface ToolbarPaneProps {
  hasSelection: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onExecCommand: (cmd: string) => void;
  onImportCsv: (csvText: string) => void;
  onExportCsv: () => void;
}

const BG_PRESETS = [
  { label: 'Slate', color: '#2d3748' },
  { label: 'Navy', color: '#1e3a8a' },
  { label: 'Emerald', color: '#064e3b' },
  { label: 'Crimson', color: '#7f1d1d' },
  { label: 'Amber', color: '#78350f' },
];

const TEXT_PRESETS = [
  { label: 'White', color: '#ffffff' },
  { label: 'Cyan', color: '#38bdf8' },
  { label: 'Green', color: '#4ade80' },
  { label: 'Yellow', color: '#facc15' },
  { label: 'Red', color: '#f87171' },
];

const UNIT_PRESETS = ['JPY', 'USD', '%', '個', 'h', 'ms'];

export const ToolbarPane: React.FC<ToolbarPaneProps> = ({
  hasSelection,
  canUndo,
  canRedo,
  onExecCommand,
  onImportCsv,
  onExportCsv,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const btnBase: React.CSSProperties = {
    backgroundColor: '#1e293b',
    color: '#e2e8f0',
    border: '1px solid #334155',
    borderRadius: '4px',
    padding: '3px 8px',
    fontSize: '11px',
    cursor: hasSelection ? 'pointer' : 'not-allowed',
    opacity: hasSelection ? 1 : 0.45,
    display: 'inline-flex',
    alignItems: 'center',
    gap: '4px',
  };

  const alwaysBtn: React.CSSProperties = {
    ...btnBase,
    cursor: 'pointer',
    opacity: 1,
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportCsv(reader.result);
      }
      e.target.value = '';
    };
    reader.readAsText(file, 'UTF-8');
  };

  return (
    <div
      style={{
        minHeight: '36px',
        backgroundColor: '#0f172a',
        borderBottom: '1px solid #334155',
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '10px',
        padding: '4px 12px',
        fontSize: '11px',
      }}
    >
      {/* Undo / Redo */}
      <div style={{ display: 'flex', gap: '4px' }}>
        <button
          type="button"
          disabled={!canUndo}
          onClick={() => onExecCommand('undo()')}
          style={{
            ...btnBase,
            cursor: canUndo ? 'pointer' : 'not-allowed',
            opacity: canUndo ? 1 : 0.4,
          }}
          title="元に戻す (undo)"
        >
          ↩ Undo
        </button>
        <button
          type="button"
          disabled={!canRedo}
          onClick={() => onExecCommand('redo()')}
          style={{
            ...btnBase,
            cursor: canRedo ? 'pointer' : 'not-allowed',
            opacity: canRedo ? 1 : 0.4,
          }}
          title="やり直す (redo)"
        >
          ↪ Redo
        </button>
      </div>

      <div style={{ width: '1px', height: '18px', backgroundColor: '#334155' }} />

      {/* 背景色 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
        <span style={{ color: '#64748b' }}>BG:</span>
        {BG_PRESETS.map((p) => (
          <button
            key={p.color}
            type="button"
            disabled={!hasSelection}
            onClick={() => onExecCommand(`style($sel, { bgColor: '${p.color}' })`)}
            title={`背景色: ${p.label}`}
            style={{
              width: '18px',
              height: '18px',
              borderRadius: '3px',
              backgroundColor: p.color,
              border: '1px solid #475569',
              cursor: hasSelection ? 'pointer' : 'not-allowed',
              opacity: hasSelection ? 1 : 0.45,
            }}
          />
        ))}
        <button
          type="button"
          disabled={!hasSelection}
          onClick={() => onExecCommand('style($sel, { bgColor: null })')}
          style={btnBase}
          title="背景色をリセット"
        >
          ×
        </button>
      </div>

      <div style={{ width: '1px', height: '18px', backgroundColor: '#334155' }} />

      {/* 文字色 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
        <span style={{ color: '#64748b' }}>Text:</span>
        {TEXT_PRESETS.map((p) => (
          <button
            key={p.color}
            type="button"
            disabled={!hasSelection}
            onClick={() => onExecCommand(`style($sel, { textColor: '${p.color}' })`)}
            title={`文字色: ${p.label}`}
            style={{
              width: '18px',
              height: '18px',
              borderRadius: '3px',
              backgroundColor: '#1e293b',
              color: p.color,
              fontWeight: 'bold',
              fontSize: '11px',
              border: '1px solid #475569',
              cursor: hasSelection ? 'pointer' : 'not-allowed',
              opacity: hasSelection ? 1 : 0.45,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            A
          </button>
        ))}
        <button
          type="button"
          disabled={!hasSelection}
          onClick={() => onExecCommand('style($sel, { textColor: null })')}
          style={btnBase}
          title="文字色をリセット"
        >
          ×
        </button>
      </div>

      <div style={{ width: '1px', height: '18px', backgroundColor: '#334155' }} />

      {/* 頻出Unit */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
        <span style={{ color: '#64748b' }}>Unit:</span>
        {UNIT_PRESETS.map((u) => (
          <button
            key={u}
            type="button"
            disabled={!hasSelection}
            onClick={() => onExecCommand(`schema($sel, { unit: '${u}' })`)}
            style={btnBase}
            title={`単位を設定: ${u}`}
          >
            {u}
          </button>
        ))}
        <button
          type="button"
          disabled={!hasSelection}
          onClick={() => onExecCommand('schema($sel, { unit: null })')}
          style={btnBase}
          title="単位を解除"
        >
          None
        </button>
      </div>

      <div style={{ width: '1px', height: '18px', backgroundColor: '#334155' }} />

      {/* Clear */}
      <button
        type="button"
        disabled={!hasSelection}
        onClick={() => onExecCommand('clear($sel)')}
        style={{
          ...btnBase,
          color: '#fca5a5',
          borderColor: '#7f1d1d',
        }}
        title="選択セルのデータとスタイルを消去"
      >
        Clear
      </button>

      {/* CSV 入出力（右寄せ） */}
      <div style={{ marginLeft: 'auto', display: 'flex', gap: '6px' }}>
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,text/csv"
          onChange={handleFileChange}
          style={{ display: 'none' }}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          style={alwaysBtn}
          title="CSVファイルを読み込み（選択セルまたは0:0から展開）"
        >
          📥 Import CSV
        </button>
        <button
          type="button"
          onClick={onExportCsv}
          style={{
            ...alwaysBtn,
            borderColor: '#0284c7',
            color: '#38bdf8',
          }}
          title={
            hasSelection
              ? '選択範囲をUTF-8 BOM付きCSVでダウンロード'
              : 'シート全体をUTF-8 BOM付きCSVでダウンロード'
          }
        >
          📤 {hasSelection ? 'Export Selection CSV' : 'Export All CSV'}
        </button>
      </div>
    </div>
  );
};