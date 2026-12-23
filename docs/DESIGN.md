# My Worship — Design

- **Reuse map**: Pure JS modules shared by Electron main, unit tests, and renderer via preload bridge. No frontend framework.
- **Single source of truth**: Slide/theme/schedule schemas live in `src/core/validate.js`; book aliases (EN + Tagalog) in `src/core/books.js`; defaults in `src/core/defaults.js`.
- **Modules (one job each)**:
  - `src/core/lyrics.js`: `parseLyrics(text) -> slides[]` (blank-line split, section labels).
  - `src/core/books.js`: 66 canonical books + EN/Tagalog aliases.
  - `src/core/scripture.js`: `parseReference(input)`, `formatReference(ref)`, lookup verses from loaded JSON.
  - `src/core/schedule.js`: `.jlyw` JSON serialize/parse/round-trip validation.
  - `src/core/validate.js`: IPC and WebSocket payload validation.
  - `src/core/defaults.js`: default themes, settings, sample songs.
  - `src/db/store.js`: SQLite persistence behind one seam (`createStore(dbPath)` using `node:sqlite`).
  - `src/main/ws-server.js`: LAN WebSocket server (off by default) with pairing code auth, Origin allowlist check, and per-IP failed-attempt throttle.
  - `src/main/state.js`: central presentation state machine (schedule, preview, live, overlay, flags).
  - `src/main/main.js`: Electron lifecycle, windows, menus, IPC handlers, `--smoke` flag.
  - `src/main/preload.js`: `contextBridge` API (`contextIsolation: true`, `nodeIntegration: false`).
  - `src/renderer/`: `index.html`, `output.html`, `app.js`, `output.js`, `styles.css`.
- **Extension point**: WebSocket command map in `src/main/ws-server.js` for Phase 2 Android remote; Bible loader accepts any normalized JSON file.
- **NOT built in Phase 1**: cloud sync, NDI/OBS output, PowerPoint/PDF import, CCLI SongSelect import, audio playback, multi-language UI translation, Android remote app itself.

---

## Phase 1.5 — AI-Controllable API, MIDI Map, Connector & Auto-Setup

### Reuse Map (existing code reused, not duplicated)
- `src/core/lyrics.js:13` — `parseLyrics(text)` reused by REST `POST /songs/import`, `POST /schedule/items`, `bootstrap` folder import, and UI IPC.
- `src/core/scripture.js:13` / `:64` / `:75` — `parseReference`, `formatReference`, `lookupVerses` reused by REST `GET /scripture`, connector pull, and UI IPC.
- `src/core/schedule.js:19` / `:38` / `:57` — `normalizeScheduleItem`, `serializeSchedule`, `parseSchedule` reused by REST schedule save/open/put and UI IPC.
- `src/core/validate.js:36` / `:46` / `:64` / `:80` / `:85` — `validateSong`, `validateTheme`, `validatePresentation`, `validateAlert`, `validateCountdown` reused by `src/db/store.js`, `src/main/commands.js`, and `src/main/api-server.js`.
- `src/core/defaults.js:3` / `:54` / `:98` — `DEFAULT_THEMES`, `STARTER_SONGS`, `DEFAULT_SETTINGS` extended for API, MIDI, and JLYCC connector settings.
- `src/db/store.js:18` — `createStore(dbPath)` remains the single SQLite seam (`node:sqlite`), extended with `api_tokens` (SHA-256 hashed) and `audit_log` tables.
- `src/main/state.js:9` — `createPresentationState()` remains the single presentation state machine.
- `src/main/ws-server.js:17` — `createWsControlServer()` delegates commands through the shared `commands` module instead of duplicating dispatch.

### Single Source of Truth: `src/main/commands.js`
One module `createCommands(deps)` holds every application operation:
- Library: songs CRUD + batch text import, themes CRUD, scripture lookup.
- Schedule: get/replace/add/remove/reorder/save/open `.jlyw`.
- Live: `next`, `prev`, `nextItem`, `prevItem`, `clear`, `logo`, `black`, `goto`, `setAlert`/`clearAlert`, `startCountdown`/`clearCountdown`.
- State & Settings: `getState`, `getSettings`, `updateSettings`, `getDisplays`, `setOutputDisplay`.
- MIDI: `getMidiMap`, `setMidiMap`.
- Automation: `bootstrap` (idempotent default theme, MIDI map, output display selection, optional songs-folder import), `pullJlycc` (read-only connector import into schedule).

Callers:
1. Electron IPC (`src/main/main.js`) -> calls `commands`.
2. WebSocket remote (`src/main/ws-server.js`) -> calls `commands`.
3. REST API (`src/main/api-server.js`, `node:http`) -> validates HTTP/auth/scopes/rate-limit, logs mutations to `audit_log`, calls `commands`.
4. MCP server (`src/mcp/server.js`, stdio JSON-RPC) -> calls REST API with bearer token from env var.

### What Is NOT Built in Phase 1.5
- Live `app.jlycc.org` HTTP contract wiring (the real API shape is unknown; connector is built against a read-only adapter interface + fake in-memory source).
- Headless Web MIDI hardware testing (renderer Web MIDI requires a physical MIDI device and Chromium runtime; pure `resolveMidi` is unit tested).
- TLS/HTTPS termination on the local REST API (binds `127.0.0.1` by default; LAN opt-in is for trusted church networks).
- OAuth / multi-user RBAC (uses scoped SHA-256 hashed Bearer tokens: `read`, `live`, `write`).
- PowerPoint/PDF import, NDI/OBS output, Android remote app.
