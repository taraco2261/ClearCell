# ClearCell

A formula-free, terminal-driven spreadsheet application built on a strict separation between **Data Objects** and **Display Objects**.

ClearCell eliminates the hidden dependency hell and fragile cell formatting of traditional spreadsheets. Instead of embedding formulas inside cells, you select cell ranges visually on a high-speed grid and manipulate pure typed data via an integrated TypeScript/JavaScript terminal, macros, and a decoupled real-time dashboard.

---

## Core Philosophy

1. **Strict Separation of Data and Display**
   - **DataObject**: Holds only raw typed values (`number`, `string`, `boolean`, `date`, `json`), schema metadata (e.g., `unit`), and per-cell `updatedAt` timestamps.
   - **DisplayObject**: Holds visual styling (`bgColor`, `textColor`, `format`) and value-driven dynamic style rules (`styleRule`). Changing appearance never corrupts underlying data types.
2. **Formula-Free & Terminal-Driven**
   - Cells never store formulas. Calculations, bulk transformations (`map`, `fill`, `seq`), and aggregations (`sum`, `avg`) are executed explicitly from the integrated terminal against the active GUI selection (`$sel`).
3. **Loop-Free Reactive Cells**
   - Cells can be bound to named macros (`reactiveMacro`) that trigger **strictly on direct user edits** in the GUI. Programmatic updates from terminals or macros do not re-trigger hooks, making infinite calculation loops structurally impossible.
4. **Decoupled Dashboard Layer**
   - Charts (`bar`, `line`) and KPI cards subscribe to the data store as a read-only view layer, updating automatically when data changes.

---

## Features

- **High-Speed Grid**: Powered by Glide Data Grid with range selection (`$sel`), direct cell editing, visual reactive badges, and dynamic value-based styling.
- **Integrated Terminal (`xterm.js`)**:
  - Real-time binding of GUI selection to `$sel` (`DataObject[]`).
  - Command history persistence (`Up`/`Down` arrows) and macro creation directly from history IDs (`macroFromHistory`, `reactiveFromHistory`).
  - Tab-cycling IntelliSense for built-in commands and auto-closing brackets/quotes.
  - PowerShell-style right-click copy/paste and full horizontal caret navigation.
- **Persistence & Undo/Redo**:
  - Automatic persistence to local SQLite (`bun:sqlite` in WAL mode) preserving individual cell `updatedAt` timestamps.
  - 20-step state snapshot Undo/Redo (`undo()`, `redo()`, and toolbar controls).
- **CSV Interoperability**:
  - RFC 4180 compliant parser/serializer with UTF-8 BOM support and automatic schema type inference on import.

---

## Tech Stack

- **Runtime & Server**: [Bun](https://bun.sh/), [Hono](https://hono.dev/) (`@hono/bun`), WebSockets, `bun:sqlite`
- **Frontend**: React, Vite, [Glide Data Grid](https://grid.glideapps.com/), [xterm.js](https://xtermjs.org/)
- **Language**: End-to-end TypeScript

---

## Getting Started

### Prerequisites
- [Bun](https://bun.sh/) installed on your system.

### Installation

```bash
git clone <your-repository-url>
cd ClearCell
bun install
```

### Development

Run the backend WebSocket/SQLite server and the Vite frontend dev server in separate terminals:

```bash
# Terminal 1: Start Bun server (port 3000)
bun run dev:server

# Terminal 2: Start Vite client (port 5173)
bun run dev:client
```

Open `http://localhost:5173` in your browser.

### Production Build & Run

```bash
bun run build
bun run start
```

---

## Terminal Command Reference

| Command | Description |
| :--- | :--- |
| `vals($sel)` | Extract raw values from selected cells as an array |
| `sum($sel)` / `avg($sel)` | Calculate sum or average of numeric cells in selection |
| `set(target, value, schema?)` | Write a value to a cell (`"0:3"` / `"A4"`) or range (`$sel`) |
| `map($sel, (v, idx) => ...)` | Transform each cell's value in selection via an iterator function |
| `fill($sel, [10, 20, 30])` | Populate selection sequentially from an array or generator function |
| `seq($sel, start, step)` | Generate a numeric sequence across selection |
| `clear($sel)` | Delete data and display styles for selected cells |
| `schema($sel, { unit: 'JPY' })` | Update schema metadata without altering values or styles |
| `style($sel, { bgColor: '#1e3a8a' })` | Update visual properties without touching data objects |
| `rule($sel, "val < 0 ? { textColor: '#f87171' } : null")` | Apply dynamic value-driven style rules |
| `macro("name", "code")` | Save a named reusable macro to SQLite |
| `macroFromHistory("name", [1, 2])` | Bundle executed history IDs into a named macro |
| `run("name")` | Execute a saved macro |
| `reactive($sel, "macroName")` | Bind a macro to fire when the user directly edits the cell |
| `chart("Title", "bar", "A2:A4", "B2:B4")` | Add a bar or line chart widget to the dashboard |
| `kpi("Title", "B4")` | Add a single-value KPI card to the dashboard |
| `undo()` / `redo()` | Step backward or forward through state history (up to 20 steps) |
| `utcNow()` / `now()` / `today()` | Return formatted timestamp or date strings |

---

## License

MIT