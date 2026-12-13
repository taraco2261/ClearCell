import { Hono } from 'hono';
import { serveStatic } from '@hono/bun';
import { EMBEDDED_ASSETS } from './embeddedAssets';
import type { ClientMessage } from '../shared/types';
import { ClearCellStore } from './store';
import { evaluateCommand } from './evaluator';


const app = new Hono();
const rawArgs = Bun.argv.slice(2);
if (rawArgs.includes('-h') || rawArgs.includes('--help')) {
  console.log(`Usage: clearcell [db-path] [--port <number>] [--no-open]`);
  process.exit(0);
}
if (rawArgs.includes('-v') || rawArgs.includes('--version')) {
  console.log('ClearCell v0.4.0');
  process.exit(0);
}

let port = Number(process.env.PORT || 3000);
let noOpen = rawArgs.includes('--no-open');
let cliDbArg: string | undefined;

for (let i = 0; i < rawArgs.length; i++) {
  const arg = rawArgs[i]!;
  if (arg === '--port' && rawArgs[i + 1]) {
    port = Number(rawArgs[++i]);
  } else if (arg.startsWith('--port=')) {
    port = Number(arg.split('=')[1]);
  } else if (!arg.startsWith('-')) {
    cliDbArg = arg;
  }
}

const initialDbPath = cliDbArg || process.env.CLEARCELL_DB || './clearcell.db';
const store = new ClearCellStore(initialDbPath);

// 埋め込みアセットがあればメモリから配信（単一バイナリ用）、なければ開発用 ./dist を配信
if (Object.keys(EMBEDDED_ASSETS).length > 0) {
  app.get('/*', (c) => {
    const reqPath = c.req.path === '/' ? '/index.html' : c.req.path;
    const asset = EMBEDDED_ASSETS[reqPath] ?? EMBEDDED_ASSETS['/index.html'];
    if (!asset) return c.text('Not Found', 404);
    const bytes = Buffer.from(asset.b64, 'base64');
    return new Response(bytes, {
      headers: { 'Content-Type': asset.mime },
    });
  });
} else {
  app.use('/*', serveStatic({ root: './dist' }));
}

function parseUserInput(
  raw: string,
  preferredType?: string
): { value: unknown; type: 'number' | 'string' | 'boolean' } {
  const trimmed = raw.trim();
  if (preferredType === 'number' || (trimmed !== '' && !Number.isNaN(Number(trimmed)))) {
    const num = Number(trimmed);
    if (!Number.isNaN(num)) {
      return { value: num, type: 'number' };
    }
  }
  if (trimmed.toLowerCase() === 'true') return { value: true, type: 'boolean' };
  if (trimmed.toLowerCase() === 'false') return { value: false, type: 'boolean' };
  return { value: raw, type: 'string' };
}

function sendSync(ws: any, includeHistory = false) {
  ws.send(
    JSON.stringify({
      type: 'SYNC_STATE',
      data: store.data,
      display: store.display,
      charts: store.charts,
      canUndo: store.canUndo,
      canRedo: store.canRedo,
      dbPath: store.db.dbPath,
      namedRanges: store.namedRanges,
      ...(includeHistory
        ? { history: store.db.getRecentHistory(50).map((h) => h.command) }
        : {}),
    })
  );
}

const server = Bun.serve({
  port,
  fetch(req, server) {
    const url = new URL(req.url);
    if (url.pathname === '/ws') {
      if (server.upgrade(req)) return;
      return new Response('WebSocket upgrade failed', { status: 500 });
    }
    return app.fetch(req, server);
  },
  websocket: {
    open(ws) {
      sendSync(ws, true);
    },
    message(ws, message) {
      const msg = JSON.parse(String(message)) as ClientMessage;

      if (msg.type === 'SELECT_RANGE') {
        store.currentSelection = msg.range;
        return;
      }

      if (msg.type === 'IMPORT_CSV') {
        store.pushSnapshot();
        const startCol = msg.startCoord?.col ?? store.currentSelection?.start.col ?? 0;
        const startRow = msg.startCoord?.row ?? store.currentSelection?.start.row ?? 0;
        const stats = store.importCsvText(msg.csvText, startCol, startRow);
        store.persist();
        sendSync(ws);
        ws.send(
          JSON.stringify({
            type: 'TERM_OUTPUT',
            text: `\x1b[36m[CSV Import]\x1b[0m Imported ${stats.rows} row(s) x ${stats.cols} col(s) at [${startCol}:${startRow}].\r\n`,
          })
        );
        return;
      }

      if (msg.type === 'USER_EDIT_CELL') {
        store.pushSnapshot();
        const prev = store.data[msg.id];
        const parsed = parseUserInput(msg.rawValue, prev?.schema.type);

        store.data[msg.id] = {
          id: msg.id,
          value: parsed.value,
          schema: {
            type: parsed.type,
            unit: prev?.schema.unit,
          },
          updatedAt: Date.now(),
          ...(prev?.reactiveMacro ? { reactiveMacro: prev.reactiveMacro } : {}),
        };

        const targetCell = store.data[msg.id]!;

        if (targetCell.reactiveMacro) {
          const macro = store.db.getMacro(targetCell.reactiveMacro);
          if (macro) {
            const res = evaluateCommand(macro.code, store, {
              selfCell: targetCell,
              isNested: true,
            });
            ws.send(
              JSON.stringify({
                type: 'TERM_OUTPUT',
                text: `\x1b[36m[Reactive:${targetCell.reactiveMacro}]\x1b[0m ${res.output}`,
                isError: res.isError,
              })
            );
          } else {
            ws.send(
              JSON.stringify({
                type: 'TERM_OUTPUT',
                text: `[Reactive Error] Macro '${targetCell.reactiveMacro}' not found.\r\n`,
                isError: true,
              })
            );
          }
        }

        store.persist();
        sendSync(ws);
        return;
      }

      if (msg.type === 'EXEC_COMMAND') {
        const trimmed = msg.command.trim();
        if (
          !trimmed.startsWith('history(') &&
          trimmed !== 'undo()' &&
          trimmed !== 'redo()'
        ) {
          store.db.appendHistory(msg.command);
        }

        const result = evaluateCommand(msg.command, store);

        if (result.mutated) {
          store.persist();
          sendSync(ws);
          store.db.appendAuditLog(msg.command, result.output.trim());
        }

        ws.send(
          JSON.stringify({
            type: 'TERM_OUTPUT',
            text: result.output,
            isError: result.isError,
          })
        );
      }
    },
  },
});

console.log(`ClearCell Server running at http://localhost:${server.port}`);

const url = `http://localhost:${server.port}`;
console.log(`ClearCell Server running at ${url}`);
console.log(`Database: ${store.db.dbPath}`);

if (!noOpen && Object.keys(EMBEDDED_ASSETS).length > 0) {
  const opener =
    process.platform === 'win32'
      ? ['cmd', '/c', 'start', '', url]
      : process.platform === 'darwin'
      ? ['open', url]
      : ['xdg-open', url];
  Bun.spawn(opener, { stdout: 'ignore', stderr: 'ignore' });
}

const shutdown = () => {
  store.db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);