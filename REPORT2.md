# JLY Worship — Phase 1.5 Report

## Built
AI-controllable local REST API, stdio MCP server, MIDI map with Learn UI, read-only `app.jlycc.org` connector adapter, idempotent auto-setup bootstrap, and Options UI additions. Zero new runtime dependencies added. No remote push.

Commits on `main`:
- `464dcc5` `feat: add midi map core, phase 1.5 defaults, validators, and hashed token/audit store`
  - Appended Phase 1.5 design section (reuse map, single source of truth `commands`, what is NOT built) to `docs/DESIGN.md`.
  - Added `src/core/midi.js` (`DEFAULT_MIDI_MAP` starting at C3, `parseMidiBytes`, pure `resolveMidi`, `validateMidiMap`, `formatMidiBinding`).
  - Extended `src/core/defaults.js` (`apiEnabled: false`, `apiPort: 8790`, `apiAllowLan: false`, `midiEnabled: true`, `midiMap`, `jlyccBaseUrl`, `jlyccToken`).
  - Extended `src/core/validate.js` with validators for tokens, batch song imports, schedule reorder, live goto, bootstrap, and connector pull.
  - Extended `src/db/store.js` with `api_tokens` (SHA-256 hashed, constant-time compare, `read|live|write` scopes) and `audit_log` tables.
- `adab3b8` `feat: add shared commands module and read-only jlycc connector adapter`
  - Added `src/main/commands.js` as the single source of truth called by UI IPC, WebSocket control server, and REST API server.
  - Added `src/connectors/jlycc-app.js` read-only adapter interface (`fetchServiceSchedule(date)`) plus `createFakeJlyccSource(fixtures)`.
- `9a6ec43` `feat: add local REST API server with bearer auth, scopes, rate limit, audit log, and openapi.json`
  - Added `src/main/api-server.js` (`node:http`, off by default, binds `127.0.0.1:8790` unless `apiAllowLan` is true).
  - Endpoints: `GET /openapi.json`, `GET /state`, songs CRUD + `POST /songs/import`, `GET /scripture`, schedule `GET/PUT/items/reorder/save/open`, themes CRUD, `POST /live/{next,prev,nextItem,prevItem,clear,logo,black,goto}`, `POST /alert`, `POST /timer`, `GET/PUT /settings`, `GET /settings/displays`, `PUT /settings/output-display`, `GET/PUT /midi/map`, `POST /setup/bootstrap`, `POST /connectors/jlycc/pull`.
  - Enforces Bearer auth, scopes (`read | live | write`), constant-time SHA-256 verification, 2 MB JSON size limit, sliding-window rate limit (429 + `Retry-After`), and SQLite audit logging of all non-GET calls.
  - Updated `src/main/ws-server.js` to delegate live commands through `commands` when provided.
- `adb7b90` `feat: add stdio MCP server and docs/AI-SETUP.md`
  - Added `src/mcp/server.js` (minimal zero-dependency JSON-RPC 2.0 over stdio, `--api` and `--token-env` flags) mirroring the REST API tools.
  - Added `docs/AI-SETUP.md` with Claude/agy/Hermes MCP config, `--create-token` CLI usage, scope table, and `curl` examples.
- `d0eaf1f` `feat: wire shared commands, --create-token CLI, API/MIDI/connector IPC and Options UI`
  - Wired `createCommands`, `startApiServer`, and `--create-token --name <name> --scope <scope>` CLI flag in `src/main/main.js`.
  - Added IPC bridge methods in `src/main/preload.js` (`contextIsolation: true`, `nodeIntegration: false`).
  - Added `API` and `MIDI` toolbar buttons, `Options` menu entries (`Local API & Tokens...`, `MIDI Map...`, `JLYCC App Connector...`), token manager (create/show-once/revoke), MIDI Learn modal + Web MIDI runtime listener, and connector settings modal in `src/renderer/index.html` and `src/renderer/app.js`.
- Test commit: `tests/midi.test.js`, `tests/jlycc-connector.test.js`, `tests/api-server.test.js`, `tests/mcp-server.test.js`.

## Tested
- **Unit & integration tests**: `npm test` (`node --test tests/*.test.js`)
  - Result: **21 tests, 0 suites, 21 pass, 0 fail, 0 skipped** (`334.092ms`).
  - All 11 existing Phase 1 tests still pass.
  - New tests cover:
    - Auth: no token `401`, wrong token `401`, revoked token `401`, `read` cannot write/live `403`, `live` cannot write `403`, `write` allowed, tokens stored SHA-256 hashed (not plaintext), audit log populated.
    - `GET /openapi.json` valid JSON listing every route.
    - Every REST endpoint happy path + bad-input case (songs CRUD + import, scripture, schedule GET/PUT/items/reorder/save/open/delete, themes CRUD, live controls + goto, alert, timer, state, settings/displays/output-display, midi/map, bootstrap, connector pull).
    - Rate limiting (`429` + `Retry-After`).
    - Bootstrap idempotency (run twice = same state, 0 changes on second run).
    - MCP server stdio `initialize`, `tools/list`, and `tools/call` round trip (`add_song` + `list_songs`) against an ephemeral test REST API server.
    - `resolveMidi` (Note-On C3..D4, note-off/velocity 0 ignored, channel matching, CC, omni, `alert(n)`, `timer(n)`) and `validateMidiMap`.
    - `jlycc-app` connector with fake in-memory source, missing/bad date, unconfigured state, and `notWired: true` when no adapter source is supplied.
- **Electron smoke test**: `npm run smoke` (`electron . --smoke`)
  - Result: **exit code 0, printed `SMOKE OK`**.

## NOT tested
- **Web MIDI hardware input**: cannot be tested headless without a Chromium GUI session and physical MIDI controller. Pure `resolveMidi` and `validateMidiMap` are unit tested.
- **Live `app.jlycc.org` connector**: real `app.jlycc.org` HTTP API schema is UNKNOWN; live HTTP calls are NOT wired and NOT tested. Connector was tested only against `createFakeJlyccSource`.
- **Interactive Options UI modals**: API toggle, token manager, MIDI Learn button, and connector modal were wired and verified to boot cleanly in `--smoke`, but not manually clicked through in a GUI session.
- **LAN binding (`apiAllowLan: true` / `0.0.0.0`)**: REST API was tested on `127.0.0.1` ephemeral port only.
- **Windows installer build / runtime**: unchanged from Phase 1; not re-built in Phase 1.5.

## Assumptions
- `src/mcp/server.js` uses a minimal zero-dependency JSON-RPC 2.0 stdio implementation instead of `@modelcontextprotocol/sdk` so it runs offline with no added npm dependencies.
- REST API uses `node:http` with zero new dependencies and binds `127.0.0.1:8790` by default (off by default). Tests bind ephemeral port `0` (port `8765` is reserved/taken on this Mac).
- Scope hierarchy: `read` (GET only), `live` (`read` + `/live/*`, `/alert`, `/timer`), `write` (`read` + `live` + mutations).
- Raw connector token (`jlyccToken`) is masked as `'***'` on `GET /settings` and API tokens are stored strictly as SHA-256 hex digests.
- No git remote push performed.

RESULT: DONE
