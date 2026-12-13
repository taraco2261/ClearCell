import { COMMAND_NAME_SET } from './commandRegistry';

export type TokenType =
  | 'command'
  | 'variable'
  | 'string'
  | 'number'
  | 'operator'
  | 'paren'
  | 'identifier'
  | 'whitespace'
  | 'other';

export interface Token {
  type: TokenType;
  value: string;
  depth?: number; // 括弧のネスト深さ
}

export function tokenizeCommand(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let parenDepth = 0;

  while (i < input.length) {
    const ch = input[i]!;

    // 1. 空白
    if (/\s/.test(ch)) {
      let end = i + 1;
      while (end < input.length && /\s/.test(input[end]!)) end++;
      tokens.push({ type: 'whitespace', value: input.slice(i, end) });
      i = end;
      continue;
    }

    // 2. 文字列リテラル ("...", '...', `...`)
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      let end = i + 1;
      while (end < input.length) {
        if (input[end] === '\\') {
          end += 2;
          continue;
        }
        if (input[end] === quote) {
          end++;
          break;
        }
        end++;
      }
      tokens.push({ type: 'string', value: input.slice(i, end) });
      i = end;
      continue;
    }

    // 3. 変数・セル参照 ($sel, $sales, $A1 など)
    if (ch === '$') {
      let end = i + 1;
      while (end < input.length && /[a-zA-Z0-9_]/.test(input[end]!)) end++;
      tokens.push({ type: 'variable', value: input.slice(i, end) });
      i = end;
      continue;
    }

    // 4. 数値リテラル
    if (/[0-9]/.test(ch)) {
      let end = i + 1;
      while (end < input.length && /[0-9._]/.test(input[end]!)) end++;
      tokens.push({ type: 'number', value: input.slice(i, end) });
      i = end;
      continue;
    }

    // 5. 括弧（ネスト深さ付き）
    if (ch === '(' || ch === '[' || ch === '{') {
      tokens.push({ type: 'paren', value: ch, depth: parenDepth });
      parenDepth++;
      i++;
      continue;
    }
    if (ch === ')' || ch === ']' || ch === '}') {
      parenDepth = Math.max(0, parenDepth - 1);
      tokens.push({ type: 'paren', value: ch, depth: parenDepth });
      i++;
      continue;
    }

    // 6. 識別子 / コマンド名
    if (/[a-zA-Z_]/.test(ch)) {
      let end = i + 1;
      while (end < input.length && /[a-zA-Z0-9_]/.test(input[end]!)) end++;
      const word = input.slice(i, end);
      const isCmd = COMMAND_NAME_SET.has(word);
      tokens.push({ type: isCmd ? 'command' : 'identifier', value: word });
      i = end;
      continue;
    }

    // 7. パイプ・アロー・演算子
    const twoChar = input.slice(i, i + 2);
    if (['|>', '=>', '==', '!=', '<=', '>=', '&&', '||'].includes(twoChar)) {
      tokens.push({ type: 'operator', value: twoChar });
      i += 2;
      continue;
    }
    if ('|=+-*/<>?:,'.includes(ch)) {
      tokens.push({ type: 'operator', value: ch });
      i++;
      continue;
    }

    tokens.push({ type: 'other', value: ch });
    i++;
  }

  return tokens;
}

const RAINBOW_COLORS = [
  '\x1b[38;5;220m', // 0: ゴールドイエロー
  '\x1b[38;5;213m', // 1: ピンクマゼンタ
  '\x1b[38;5;81m',  // 2: スカイシアン
  '\x1b[38;5;120m', // 3: ミントグリーン
];

const RESET = '\x1b[0m';

export function highlightToAnsi(input: string): string {
  const tokens = tokenizeCommand(input);
  return tokens
    .map((t) => {
      switch (t.type) {
        case 'command':
          return `\x1b[1;36m${t.value}${RESET}`; // 太字シアン
        case 'variable':
          return `\x1b[33m${t.value}${RESET}`; // イエロー
        case 'string':
          return `\x1b[32m${t.value}${RESET}`; // グリーン
        case 'number':
          return `\x1b[94m${t.value}${RESET}`; // ライトブルー
        case 'operator':
          return `\x1b[90m${t.value}${RESET}`; // グレー
        case 'paren': {
          const color = RAINBOW_COLORS[(t.depth ?? 0) % RAINBOW_COLORS.length]!;
          return `${color}${t.value}${RESET}`;
        }
        default:
          return t.value;
      }
    })
    .join('');
}

export function splitPipelineStages(input: string): string[] {
  const tokens = tokenizeCommand(input);
  const stages: string[] = [];
  let current = '';
  let depth = 0;

  for (const t of tokens) {
    if (t.type === 'paren') {
      if (t.value === '(' || t.value === '[' || t.value === '{') depth++;
      else depth = Math.max(0, depth - 1);
    }
    if (t.type === 'operator' && t.value === '|>' && depth === 0) {
      stages.push(current.trim());
      current = '';
    } else {
      current += t.value;
    }
  }
  if (current.trim().length > 0) {
    stages.push(current.trim());
  }
  return stages;
}