import type { DataObject } from './types';

// RFC 4180 準拠の CSV パーサー（BOM除去・クォート内改行・""エスケープ対応）
export function parseRFC4180(rawText: string): string[][] {
  // UTF-8 BOM (\uFEFF) が先頭にあれば除去
  const text = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i++; // エスケープされた引用符をスキップ
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        currentRow.push(currentField);
        currentField = '';
      } else if (ch === '\r' && next === '\n') {
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = '';
      } else {
        currentField += ch;
      }
    }
  }

  // 最終フィールドの確定（末尾の空行は除外）
  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows;
}

// 2次元配列を RFC 4180 準拠の CSV 文字列へシリアライズ（BOM付与オプション付き）
export function serializeRFC4180(grid: unknown[][], withBom = true): string {
  const escapeField = (val: unknown): string => {
    if (val === null || val === undefined) return '';
    const str = typeof val === 'object' ? JSON.stringify(val) : String(val);
    if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = grid.map((row) => row.map(escapeField).join(','));
  const body = lines.join('\r\n');
  return withBom ? `\uFEFF${body}` : body;
}

// CSVの文字列セルを ClearCell の値とスキーマへ明示的に型推論する
export function parseCsvCellValue(raw: string): {
  value: unknown;
  type: DataObject['schema']['type'];
} {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { value: null, type: 'string' };
  }

  // 数値判定（先頭ゼロのコード番号 "0012" などは文字列として保護）
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (!Number.isNaN(num)) {
      return { value: num, type: 'number' };
    }
  }

  // 真偽値判定
  if (trimmed.toLowerCase() === 'true') return { value: true, type: 'boolean' };
  if (trimmed.toLowerCase() === 'false') return { value: false, type: 'boolean' };

  // ISO日付・日時判定 (YYYY-MM-DD または YYYY-MM-DDTHH:mm...)
  if (/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?Z?)?$/.test(trimmed)) {
    return { value: trimmed, type: 'date' };
  }

  return { value: raw, type: 'string' };
}