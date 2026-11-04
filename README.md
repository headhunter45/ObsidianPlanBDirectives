# MDX Preview & Directive Playground (POC)

An experimental local developer playground located at `Experiments/mdx-preview` designed to explore **MDX, YAML frontmatter, and custom directives** (`remark-directive`) for dynamic narrative documents, modeled after the **Plan B Engine's GameState and expression systems** (logical, numeric, and string expressions).

This POC serves as a testbed for deciding which directives to implement for the desktop visual novel editor in `Editor/App`.

---

## Key Features

1. **Split-Screen MDX & Directives Workspace:**
   - **Left:** Raw document editor (Markdown / MDX / Directives) powered by CodeMirror with syntax highlighting, line numbers, and live word/character counters.
   - **Center:** Draggable resizable splitter divider between editor and preview.
   - **Right:** Live rendered HTML document preview that dynamically re-renders whenever document text, directives, or game state variables change.

2. **YAML Frontmatter Inspection:**
   - Extracts and parses YAML frontmatter using `yaml`.
   - Displays an optional metadata banner in the preview showing active scene, author, characters, and other context keys.

3. **Floating Draggable & Resizable GameState Inspector:**
   - Draggable by header across the viewport.
   - Resizable via bottom-right grip.
   - **Window Controls:** Minimize button (collapses to a compact title bar / mini-stats pill) and Close button (hides window).
   - **Header Toggle Button:** Always available in the top navbar with an active indicator badge to reopen or un-minimize the window.
   - **Sections & Controls:**
     - **Flags (Booleans):** Interactive toggles (ON/OFF), add new custom flag, delete flag.
     - **Numbers:** Number stepper controls (`+` / `-`), custom value inputs, add new numeric variable.
     - **Strings:** Editable string inputs (including `currentScene`), add new string variable.
     - **Inventory:** Tag chips with toggle / add / remove item IDs.
     - **Met Characters:** Chips with toggle / add / remove character IDs.
     - **Live Expression Evaluator:** Test arbitrary logic expressions (e.g., `flag('isTrialActive') && num('penaltyCount') > 0`) against live state with instant boolean/value feedback.
     - **Reset:** Restore default game state anytime.

4. **Collapsible & Resizable Bottom Panel (Directives Registry Editor):**
   - Resizable drag bar to expand or shrink height.
   - Collapse / expand toggle button.
   - In-app JavaScript / TypeScript editor to author custom directive handlers live.
   - **Independent LocalStorage Persistence:** Directives code is saved under its own `localStorage` key so your directives remain active when switching or creating documents!
   - Built-in syntax error detector and error banner.
   - **Built-in API Guide:** Modal documentation explaining the context object passed to directives.

5. **Document Management:**
   - Saved in `localStorage` with active document tracking.
   - **New Document:** Prompts for title and generates skeleton template.
   - **Duplicate / Rename / Delete:** Full document lifecycle controls.
   - **Preset Documents:**
     - *Trial: Cross-Examination of Frank Sahwit* (Ace Attorney style contradiction, courtroom dialogue, blackout record evidence, penalty meter, and interactive objection choice).
     - *Investigation: Studio Crime Scene* (studio gatehouse search, missing map check, character encounters).
     - *MDX Directives & Expressions Reference* (complete syntax guide for all supported directives).

6. **Node.js / TypeScript API Server (`server/`) & Dynamic Port Discovery:**
   - Express server configured in `server/index.ts`.
   - **Port Auto-Increment:** Starts checking at port 3001 (or `process.env.PORT`). If occupied (`EADDRINUSE`), it automatically increments (3002, 3003...) until a free port is found.
   - **Dynamic Proxy Resolution:** The active server port is written to `.api-port`; Vite's dev server (`vite.config.ts`) dynamically routes `/api` requests to whatever port the server bound to.
   - **Vite Port Auto-Increment:** Vite starts checking at port 5173 with `strictPort: false`, automatically advancing to 5174, 5175, etc. if occupied.
   - Endpoints:
     - `GET /api/health`: Health status, active port, and server uptime.
     - `GET /api/docs`: List `.md` / `.mdx` files saved on local disk in `server/saved_docs/`.
     - `GET /api/docs/:id`: Load file content from disk.
     - `POST /api/docs/save`: Save document directly to local disk.

---

## Supported Directives Out-of-the-Box

| Directive Syntax | Kind | Description | Example |
| :--- | :--- | :--- | :--- |
| `:::if{cond="..."}` | Container | Conditionally renders block based on expression, flag, item, character, or scene | `:::if{cond="hasItem('AttorneyBadge')"}` |
| `:::unless{cond="..."}` | Container | Inverted conditional display | `:::unless{flag="hasContradictionDiscovered"}` |
| `:var[name]` / `:var{expr="..."}` | Text | Dynamic variable interpolation or expression calculation | `:var[leadAttorney]` or `:var{expr="numbers.turnCount + 1"}` |
| `:flag[flagName]` | Text | Visual pill showing whether a flag is ON or OFF | `:flag[isTrialActive]` |
| `:::dialogue{speaker="..." mood="..."}` | Container | Formatted visual novel dialogue box with speaker nameplate and mood badge | `:::dialogue{speaker="Phoenix Wright" mood="confident"}` |
| `::evidence{id="..." name="..."}` | Leaf | Court record evidence card with possession status | `::evidence{id="BlackoutRecord" name="Blackout Record"}` |
| `:::choice{flag="..." label="..."}` | Container / Leaf | Interactive choice button that mutates GameState directly from the document | `:::choice{flag="hasContradictionDiscovered" label="OBJECTION!"}` |
| `::penalty{max=5}` | Leaf | Visual penalty gauge reflecting `numbers.penaltyCount` | `::penalty{max=5}` |
| `::callout[Title]{type="info"}` | Leaf / Container | Highlighted alert box (`info`, `warning`, `danger`, `success`) | `::callout[Caution]{type="warning"}` |
| `:badge[Text]{variant="success"}` | Text | Inline color-coded tag badge | `:badge[Guilty]{variant="danger"}` |

---

## Getting Started

From `Experiments/mdx-preview`:

```bash
# Install dependencies:
yarn install

# Run both Vite frontend and Express API concurrently:
yarn dev

# Or run client only:
yarn dev:client

# Or run API server only:
yarn dev:server

# Build production bundle:
yarn build
```

