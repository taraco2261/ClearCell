import React, { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { BUILTIN_VARS, COMMAND_REGISTRY } from '../../shared/commandRegistry';
import { highlightToAnsi } from '../../shared/lexer';

interface TerminalPaneProps {
  onCommand: (cmd: string) => void;
  outputStream: { id: number; text: string; isError?: boolean } | null;
  initialHistory?: string[];
  namedRanges?: Record<string, string>;
}

const AUTO_PAIRS: Record<string, string> = {
  '(': ')',
  '[': ']',
  '{': '}',
  '"': '"',
  "'": "'",
};

const CLOSING_CHARS = new Set(Object.values(AUTO_PAIRS));

// 全角文字を2カラム、半角を1カラムとしてターミナル上の表示幅を計算
function getVisualWidth(chars: string[]): number {
  let width = 0;
  for (const ch of chars) {
    const code = ch.codePointAt(0) ?? 0;
    // ASCII範囲・半角カナ以外は全角2カラム扱い
    if (
      (code >= 0x0000 && code <= 0x007f) ||
      (code >= 0xff61 && code <= 0xff9f)
    ) {
      width += 1;
    } else {
      width += 2;
    }
  }
  return width;
}

export const TerminalPane: React.FC<TerminalPaneProps> = ({
  onCommand,
  outputStream,
  initialHistory = [],
  namedRanges,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);

  // 文字配列（コードポイント単位）とキャレット位置（0 〜 chars.length）
  const charsRef = useRef<string[]>([]);
  const cursorRef = useRef<number>(0);
  const candidatesRef = useRef<string[]>([]);
  useEffect(() => {
    const dynamicVars = Object.keys(namedRanges ?? {}).map((k) => `$${k}`);
    candidatesRef.current = [
      ...BUILTIN_VARS,
      ...dynamicVars,
      ...COMMAND_REGISTRY.map((c) => c.insertText),
    ];
  }, [namedRanges]);

  // コマンド履歴
  const historyRef = useRef<string[]>([]);
  const historyIndexRef = useRef<number>(-1);

  // Tab補完ステート
  const tabStateRef = useRef<{
    prefixStart: number;
    matches: string[];
    index: number;
  } | null>(null);

  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState<number>(0);

  useEffect(() => {
    if (initialHistory.length > 0 && historyRef.current.length === 0) {
      historyRef.current = [...initialHistory];
    }
  }, [initialHistory]);

  useEffect(() => {
    if (!containerRef.current) return;

    const term = new Terminal({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: 'Consolas, "Courier New", monospace',
      theme: {
        background: '#111827',
        foreground: '#f3f4f6',
        cursor: '#38bdf8',
        selectionBackground: 'rgba(56, 189, 248, 0.35)',
      },
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(containerRef.current);
    fitAddon.fit();

    const PROMPT = '\x1b[32mclearcell>\x1b[0m ';
    const PROMPT_VISUAL_LEN = 11; // "clearcell> " の表示幅

    // 現在カーソル直前の識別子トークンを抽出して候補バーを更新
    const updateSuggestions = () => {
      const before = charsRef.current.slice(0, cursorRef.current).join('');
      const match = before.match(/([a-zA-Z_$][a-zA-Z0-9_$]*)$/);
      if (!match) {
        setSuggestions([]);
        setActiveSuggestionIdx(0);
        return;
      }
      const word = match[1]!;
      const matched = candidatesRef.current.filter(
        (c) => c.toLowerCase().startsWith(word.toLowerCase()) && c !== word
      );
      setSuggestions(matched.slice(0, 8));
      setActiveSuggestionIdx(0);
    };

    // 行全体を再描画し、キャレットを正しい表示カラムへ移動させる
    const redrawLine = (resetTab = true) => {
      if (resetTab) {
        tabStateRef.current = null;
        updateSuggestions();
      }
      const rawText = charsRef.current.join('');
      const highlightedText = highlightToAnsi(rawText);
      const leftWidth = getVisualWidth(charsRef.current.slice(0, cursorRef.current));
      const targetCol = PROMPT_VISUAL_LEN + leftWidth + 1;
      term.write(`\r\x1b[2K${PROMPT}${highlightedText}\x1b[${targetCol}G`);
    };

    // 指定文字列を現在のキャレット位置へ挿入する
    const insertTextAtCursor = (text: string) => {
      // 改行を含むペーストはスペース等に正規化して1行コマンドとして扱う
      const clean = text.replace(/\r?\n/g, ' ');
      const insertedChars = Array.from(clean);
      charsRef.current.splice(cursorRef.current, 0, ...insertedChars);
      cursorRef.current += insertedChars.length;
      redrawLine();
    };

    term.writeln(
      '\x1b[36mClearCell Terminal Ready. [Right-Click: Copy/Paste | Tab: Complete | Arrows: Move/History]\x1b[0m'
    );
    term.write(PROMPT);

    // --- PowerShell 相当の右クリック・コピー＆ペースト ---
    const domEl = containerRef.current;
    const handleContextMenu = async (e: MouseEvent) => {
      e.preventDefault();
      if (term.hasSelection()) {
        const selected = term.getSelection();
        if (selected) {
          await navigator.clipboard.writeText(selected);
          term.clearSelection();
        }
      } else {
        try {
          const clipText = await navigator.clipboard.readText();
          if (clipText) {
            insertTextAtCursor(clipText);
            term.focus();
          }
        } catch {
          // クリップボード権限拒否時は無視
        }
      }
    };
    domEl.addEventListener('contextmenu', handleContextMenu);

    // Ctrl+C / Ctrl+V のハンドリング
    term.attachCustomKeyEventHandler((ev) => {
      if (ev.type !== 'keydown') return true;
      if (ev.ctrlKey && ev.key.toLowerCase() === 'c' && term.hasSelection()) {
        navigator.clipboard.writeText(term.getSelection());
        term.clearSelection();
        return false;
      }
      if (ev.ctrlKey && ev.key.toLowerCase() === 'v') {
        navigator.clipboard.readText().then((clipText) => {
          if (clipText) insertTextAtCursor(clipText);
        });
        return false;
      }
      return true;
    });

    // --- キー入力・矢印移動・Tab補完・閉じカッコ補完 ---
    term.onData((data) => {
      // 1. 左矢印キー (\x1b[D)
      if (data === '\x1b[D') {
        if (cursorRef.current > 0) {
          cursorRef.current -= 1;
          redrawLine();
        }
        return;
      }

      // 2. 右矢印キー (\x1b[C)
      if (data === '\x1b[C') {
        if (cursorRef.current < charsRef.current.length) {
          cursorRef.current += 1;
          redrawLine();
        }
        return;
      }

      // 3. Home (\x1b[H) / End (\x1b[F)
      if (data === '\x1b[H') {
        cursorRef.current = 0;
        redrawLine();
        return;
      }
      if (data === '\x1b[F') {
        cursorRef.current = charsRef.current.length;
        redrawLine();
        return;
      }

      // 4. Deleteキー (\x1b[3~)
      if (data === '\x1b[3~') {
        if (cursorRef.current < charsRef.current.length) {
          charsRef.current.splice(cursorRef.current, 1);
          redrawLine();
        }
        return;
      }

      // 5. 上矢印キー（履歴さかのぼり）
      if (data === '\x1b[A') {
        const hist = historyRef.current;
        if (hist.length === 0) return;
        const nextIdx =
          historyIndexRef.current === -1
            ? hist.length - 1
            : Math.max(0, historyIndexRef.current - 1);
        historyIndexRef.current = nextIdx;
        charsRef.current = Array.from(hist[nextIdx] ?? '');
        cursorRef.current = charsRef.current.length;
        redrawLine();
        return;
      }

      // 6. 下矢印キー（履歴すすみ）
      if (data === '\x1b[B') {
        const hist = historyRef.current;
        if (historyIndexRef.current === -1) return;
        const nextIdx = historyIndexRef.current + 1;
        if (nextIdx >= hist.length) {
          historyIndexRef.current = -1;
          charsRef.current = [];
          cursorRef.current = 0;
        } else {
          historyIndexRef.current = nextIdx;
          charsRef.current = Array.from(hist[nextIdx] ?? '');
          cursorRef.current = charsRef.current.length;
        }
        redrawLine();
        return;
      }

      // 7. Tabキー（インテリセンス候補サイクル補完）
      if (data === '\t') {
        if (tabStateRef.current) {
          // 連続Tab押下：次の候補へサイクル切り替え
          const st = tabStateRef.current;
          const nextIndex = (st.index + 1) % st.matches.length;
          st.index = nextIndex;
          const chosen = st.matches[nextIndex]!;
          const chosenChars = Array.from(chosen);

          charsRef.current.splice(
            st.prefixStart,
            cursorRef.current - st.prefixStart,
            ...chosenChars
          );
          cursorRef.current = st.prefixStart + chosenChars.length;
          setActiveSuggestionIdx(nextIndex);
          redrawLine(false);
        } else {
          // 初回Tab押下：カーソル直前の単語を抽出
          const before = charsRef.current.slice(0, cursorRef.current).join('');
          const match = before.match(/([a-zA-Z_$][a-zA-Z0-9_$]*)$/);
          if (!match) return;
          const word = match[1]!;
          const matches = candidatesRef.current.filter((c) =>
            c.toLowerCase().startsWith(word.toLowerCase())
          );
          if (matches.length === 0) return;

          const prefixStart = cursorRef.current - Array.from(word).length;
          const chosen = matches[0]!;
          const chosenChars = Array.from(chosen);

          charsRef.current.splice(prefixStart, Array.from(word).length, ...chosenChars);
          cursorRef.current = prefixStart + chosenChars.length;

          tabStateRef.current = {
            prefixStart,
            matches,
            index: 0,
          };
          setSuggestions(matches.slice(0, 8));
          setActiveSuggestionIdx(0);
          redrawLine(false);
        }
        return;
      }

      const code = data.charCodeAt(0);

      // 8. Enterキー（コマンド実行）
      if (code === 13) {
        term.write('\r\n');
        const cmd = charsRef.current.join('').trim();
        charsRef.current = [];
        cursorRef.current = 0;
        historyIndexRef.current = -1;
        tabStateRef.current = null;
        setSuggestions([]);

        if (cmd.length > 0) {
          historyRef.current.push(cmd);
          onCommand(cmd);
        } else {
          term.write(PROMPT);
        }
        return;
      }

      // 9. Backspaceキー
      if (code === 127) {
        if (cursorRef.current > 0) {
          const prevChar = charsRef.current[cursorRef.current - 1];
          const nextChar = charsRef.current[cursorRef.current];
          // 空のペア () [] {} "" '' の内側でBackspaceを押したらペアごと消す
          if (prevChar && AUTO_PAIRS[prevChar] === nextChar) {
            charsRef.current.splice(cursorRef.current - 1, 2);
            cursorRef.current -= 1;
          } else {
            charsRef.current.splice(cursorRef.current - 1, 1);
            cursorRef.current -= 1;
          }
          redrawLine();
        }
        return;
      }

      // 10. 通常文字入力（閉じカッコ自動補完を含む）
      if (code >= 32) {
        // 単一文字入力時の自動閉じカッコ・クォート補完
        if (data.length === 1) {
          const nextChar = charsRef.current[cursorRef.current];
          // すでに右隣に同じ閉じ記号がある場合は上書きスキップ（例: ")" を押したとき）
          if (CLOSING_CHARS.has(data) && nextChar === data) {
            cursorRef.current += 1;
            redrawLine();
            return;
          }
          // 開き記号ならペアを自動挿入して内側へキャレットを置く
          const closing = AUTO_PAIRS[data];
          if (closing) {
            charsRef.current.splice(cursorRef.current, 0, data, closing);
            cursorRef.current += 1;
            redrawLine();
            return;
          }
        }

        // 通常の文字・IME確定文字列の挿入
        const inserted = Array.from(data);
        charsRef.current.splice(cursorRef.current, 0, ...inserted);
        cursorRef.current += inserted.length;
        redrawLine();
      }
    });

    const handleResize = () => fitAddon.fit();
    window.addEventListener('resize', handleResize);
    termRef.current = term;

    return () => {
      domEl.removeEventListener('contextmenu', handleContextMenu);
      window.removeEventListener('resize', handleResize);
      term.dispose();
    };
  }, [onCommand]);

  useEffect(() => {
    if (!outputStream || !termRef.current) return;
    const prefix = outputStream.isError ? '\x1b[31m' : '\x1b[0m';
    termRef.current.write(`${prefix}${outputStream.text}\x1b[0m`);
    termRef.current.write('\x1b[32mclearcell>\x1b[0m ');
  }, [outputStream]);

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: '#111827',
        position: 'relative',
      }}
    >
      {/* インテリセンス補完候補バー（候補があるときだけ表示） */}
      {suggestions.length > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '4px 10px',
            backgroundColor: '#1e293b',
            borderBottom: '1px solid #334155',
            fontSize: '11px',
            fontFamily: 'monospace',
            overflowX: 'auto',
          }}
        >
          <span style={{ color: '#64748b' }}>Tab:</span>
          {suggestions.map((item, idx) => (
            <span
              key={item}
              style={{
                padding: '1px 6px',
                borderRadius: '3px',
                backgroundColor: idx === activeSuggestionIdx ? '#0284c7' : '#0f172a',
                color: idx === activeSuggestionIdx ? '#ffffff' : '#94a3b8',
                border: idx === activeSuggestionIdx ? '1px solid #38bdf8' : '1px solid #334155',
              }}
            >
              {item}
            </span>
          ))}
        </div>
      )}

      <div
        ref={containerRef}
        style={{
          flex: 1,
          width: '100%',
          padding: '8px',
          overflow: 'hidden',
        }}
      />
    </div>
  );
};