# JLY Worship — Phase 1 Report

## Built
Clean-room Electron + vanilla HTML/JS/CSS worship presentation desktop app (`org.jlycc.jlyworship`, product name `JLY Worship`). No frontend framework, no EasyWorship code/assets/formats, no remote push.

Commits on `main`:
- `9434c39` `feat: add core modules, sqlite store, main process, and bundled Bibles`
  - Reviewed existing `docs/DESIGN.md`, `docs/BIBLES.md`, `assets/bibles/`, `src/core/`, `src/db/store.js`, `src/main/`.
  - Changed default WebSocket control port from `8765` to `8780` (`src/core/defaults.js`, `src/main/ws-server.js`, `src/main/main.js`).
- `8f56644` `feat: add operator console and output window renderer UI`
  - Added `src/renderer/styles.css`, `src/renderer/index.html`, `src/renderer/app.js`, `src/renderer/output.html`, `src/renderer/output.js`.
  - Added `songs:parse` IPC handler (`src/main/main.js`, `src/main/preload.js`) so renderer uses `src/core/lyrics.js` as single source of truth with `contextIsolation: true` and `nodeIntegration: false`.
  - 3-panel operator layout (Schedule left, Preview middle, Live right) + bottom resource bin tabs (Songs, Scriptures, Media, Presentations, Themes, Alerts & Clock).
  - Dark/light toggle (toolbar + View menu), drag-and-drop and up/down schedule reorder, `.jlyw` save/open + recent files, live hotkeys (`ArrowLeft/Right/Up/Down`, `PageUp/PageDown`, `B`, `C`, `L`).
  - Fullscreen/windowed output window with text auto-fit, themes (background color/image, font, size, color, shadow, alignment), logo overlay, media image/HTML5 video (basic), alert banner overlay, and countdown clock overlay.
  - Remote Control modal for LAN WebSocket server (`0.0.0.0:8780` default, configurable port and pairing code).
- `0d94dba` `test: add unit tests for core, store, and websocket server`
  - `tests/lyrics.test.js`, `tests/scripture.test.js`, `tests/schedule.test.js`, `tests/store.test.js`, `tests/ws-server.test.js` (ephemeral port `0`).
- `79bd46f` `build: add app icon and Windows CI build workflow`
  - `scripts/generate-icon.js` generates original 512×512 PNG `build/icon.png` (pure Node, no external deps).
  - `.github/workflows/build-win.yml` builds Windows x64 NSIS `.exe` installer on `windows-latest`.

## Tested
- **Unit tests**: `npm test` (`node --test tests/*.test.js`)
  - Result: **11 tests, 0 suites, 11 pass, 0 fail, 0 skipped** (`173.1ms`).
  - Covers: `parseLyrics`, `parseReference`/`formatReference`/`lookupVerses` (EN + Tagalog + real KJV & ADB 1905 lookups + errors), `.jlyw` schedule round-trip & validation, SQLite `createStore` CRUD + default `wsPort === 8780`, WebSocket server auth/wrong pairing code rejection/malformed JSON/`{next,prev,nextItem,prevItem,clear,logo,black,getState}` on ephemeral port.
- **Electron smoke test**: `npm run smoke` (`electron . --smoke`)
  - Result: **exit code 0, printed `SMOKE OK`** (created main + output windows, initialized SQLite store, loaded KJV & ADB 1905 Bibles, started WS on ephemeral port, exited cleanly after 3 s).
  - Non-fatal macOS sandbox note printed by Electron: `sandbox_extension_issue_file failed ... Operation not permitted`.
- **Windows dir packaging (macOS host)**:
  - `CSC_IDENTITY_AUTO_DISCOVERY=false npm run build:win:dir` -> succeeded (`dist/win-arm64-unpacked/`).
  - `CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --win dir --x64` -> succeeded (`dist/win-unpacked/`), zipped to `dist/JLY-Worship-win-x64-dir.zip`.

## NOT tested
- NSIS `.exe` installer build on this Mac (`wine` is not installed). Use `.github/workflows/build-win.yml` on `windows-latest` to produce the `.exe` installer.
- Launching `dist/win-unpacked/JLY Worship.exe` on an actual Windows machine.
- Multi-display physical monitor fullscreen switching (code uses Electron `screen` API; tested only on single-display Mac via windowed fallback).
- Real HTML5 video file playback, image import dialogs, and drag-and-drop interaction in a manual GUI session.
- Physical Android remote client connecting over LAN (verified with `ws` client on `127.0.0.1` ephemeral port).
- Code signing (unsigned build; `CSC_IDENTITY_AUTO_DISCOVERY=false`).

## Artifacts
- `/Users/rad/work/jly-worship/build/icon.png` — `26500` bytes — sha256 `eeed6d1c818ffeea1796b47d843fd8a99a5de6fe2a6e04c6bca92726cf89480a`
- `/Users/rad/work/jly-worship/assets/bibles/kjv.json` — `4215414` bytes — sha256 `ebe378a9c479e327181a16cf6161038e6380f9e758879d9b6402dac326d8f1a0`
- `/Users/rad/work/jly-worship/assets/bibles/adb1905.json` — `4930000` bytes — sha256 `f0ca452cac34872e970e3d12f556e1c231f6f07a787dc626a75025c4ea013012`
- `/Users/rad/work/jly-worship/dist/win-unpacked/JLY Worship.exe` — `250929152` bytes — sha256 `bdcd74f1d3fbf343e243a8181ccf0aa9887761849a52b408a9865ab202eda88a`
- `/Users/rad/work/jly-worship/dist/JLY-Worship-win-x64-dir.zip` — `161285862` bytes — sha256 `f71bc95ee8f3c0e872bfd94a2ee1b06f7d449120aa9c196a30bb5d14ee0bb64e`

## Bible sources/licenses
Recorded in `docs/BIBLES.md`:
- **KJV (1769)** (`assets/bibles/kjv.json`): 66 books, 31,102 verses. Source: `thiagobodruk/bible` (`en_kjv.json`, MIT tooling; 1769 KJV text public domain outside the UK).
- **Ang Dating Biblia (1905)** (`assets/bibles/adb1905.json`): 66 books, 31,102 verses. Source: GetBible v2 (`tagalog.json`, `distribution_license: "Public Domain"`, Philippine Bible Society 1905).
- Runtime user-supplied JSON Bible import supported in the Scriptures tab (canonical, `thiagobodruk`, and GetBible v2 formats).

## Assumptions
- SQLite uses Node's built-in `node:sqlite` (`DatabaseSync`) behind `src/db/store.js`, avoiding native addon rebuild issues on Windows.
- Default WebSocket port is `8780` (port `8765` is used by another service on this Mac); tests bind ephemeral port `0`.
- Video playback is basic HTML5 `<video>` (muted, looping, local `file://` URL).
- No git remote configured; nothing pushed.

RESULT: DONE
