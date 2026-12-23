# JLY Worship — Design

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
  - `src/main/ws-server.js`: LAN WebSocket server with pairing code auth.
  - `src/main/state.js`: central presentation state machine (schedule, preview, live, overlay, flags).
  - `src/main/main.js`: Electron lifecycle, windows, menus, IPC handlers, `--smoke` flag.
  - `src/main/preload.js`: `contextBridge` API (`contextIsolation: true`, `nodeIntegration: false`).
  - `src/renderer/`: `index.html`, `output.html`, `app.js`, `output.js`, `styles.css`.
- **Extension point**: WebSocket command map in `src/main/ws-server.js` for Phase 2 Android remote; Bible loader accepts any normalized JSON file.
- **NOT built in Phase 1**: cloud sync, NDI/OBS output, PowerPoint/PDF import, CCLI SongSelect import, audio playback, multi-language UI translation, Android remote app itself.
