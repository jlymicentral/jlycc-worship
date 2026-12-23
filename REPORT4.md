# REPORT 4 — QA Gate Round 1 Fixes

## Fixed (per finding)

### Must
- **Path traversal & schedule read/write (`src/main/commands.js`, `src/core/schedule.js`)**: Added shared `resolveSafePath(root, targetPath, { ext, allowMissing })` helper (resolve, `realpathSync` + OS root-alias handling, prefix check with `path.sep`, segment-by-segment `lstatSync` symlink rejection, null-byte rejection, extension allowlist). `saveScheduleToPath` and `openScheduleFromPath` confine untrusted callers (REST/MCP) to `schedulesDir` (`<userData>/schedules`), allow `.jlyw` only, enforce `lstatSync` regular file and `<= 2 MB` size limit before read/write, and return generic `"Invalid schedule file."` with zero `JSON.parse` error text leaked.
- **`bootstrap.songsFolder` (`src/main/commands.js`)**: Confined to `approvedSongsRoots` (configured via `<userData>/songs` in `main.js` or options), validated with `resolveSafePath`, skips symlinks and non-regular files, caps each file at `256 KB` (`MAX_SONG_FILE_BYTES`), and caps total processed files at `500` (`MAX_SONGS_IMPORT_FILES`).
- **Masked `pairingCode` (`src/main/commands.js`)**: `getSettings()` masks `pairingCode` to `'***'` and adds `pairingCodeSet: Boolean(s.pairingCode)`. Local IPC `app:bootstrap` reads `store.getSettings()` directly so only the local UI sees the real code.
- **WS server hardening (`src/main/ws-server.js`, `src/core/defaults.js`, `src/db/store.js`, `src/renderer/app.js`, `docs/DESIGN.md`)**:
  - `DEFAULT_SETTINGS.wsEnabled` changed to `false` (off by default); Options UI checkbox and label updated (`Enable LAN WebSocket server (off by default)`).
  - Pairing code generated with `crypto.randomInt(100000, 1000000)` instead of `Math.random()`.
  - `verifyClient` rejects any present `Origin` header not in `allowedOrigins` (empty by default); native clients with no `Origin` header remain allowed.
  - Per-IP failed-attempt throttle: `5` failed attempts per `60s` window closes socket with `1008` and rejects further handshakes with `429` until window expires.

### Should
- **`PUT /settings` allowlist (`src/main/commands.js`, `src/main/api-server.js`)**: REST calls `commands.updateSettings(body, { allowSensitive: false })`, which allows only `themeMode`, `activeThemeId`, `wsPort`, `midiEnabled`, `jlyccBaseUrl` and rejects `apiAllowLan`, `apiEnabled`, `apiPort`, `wsEnabled`, `pairingCode`, `jlyccToken`, and unknown keys with `400`. Local IPC `settings:update` passes `{ allowSensitive: true }`.
- **Connector base URL validation (`src/connectors/jlycc-app.js`, `src/main/commands.js`)**: Added `validateConnectorBaseUrl()` requiring `https:`, exact allowlisted host (`app.jlycc.org`), and no credentials (empty string allowed to clear). Reused in `commands.updateSettings`.
- **`Host` header check (`src/main/api-server.js`)**: When `allowLan` is false and bound to loopback, returns `421` unless `Host` is `127.0.0.1`, `localhost`, `127.0.0.1:<port>`, or `localhost:<port>`.
- **Audit-log 401s (`src/main/api-server.js`)**: Logs missing/invalid Bearer token requests to `audit_log` with IP and path in `summary`, never the raw token.
- **Single route table (`src/main/api-server.js`)**: `buildRouteTable()` drives both request matching and `buildOpenApiSpec()`.
- **Full OpenAPI scope tests (`tests/api-server.test.js`)**: New test loops every path and method from `buildOpenApiSpec()`, asserting `401` with no token everywhere, `403` for `read` token on all `live`/`write` routes, and `403` for `live` token on all `write` routes.
- **Dialogs call `commands` (`src/main/main.js`)**: `openScheduleDialog` and `saveScheduleDialog` pick the path and call `commands.openScheduleFromPath(filePath, { trusted: true })` and `commands.saveScheduleToPath(filePath, { trusted: true })`.
- **MIDI action dispatch in `commands` (`src/main/commands.js`, `src/main/main.js`)**: Added `commands.runMidiAction(action, midiMap)` and delegated `midi:trigger` IPC handler to it.
- **`themes:*` and `control:*` through `commands` (`src/main/commands.js`, `src/main/main.js`)**: Added `previewItem`, `previewSlide`, and `liveSlide` with range checks; routed `themes:list`, `themes:save`, `themes:delete`, `control:previewItem`, `control:previewSlide`, `control:goLive`, and `control:liveSlide` through `commands`.
- **`--create-token` default scope (`src/main/main.js`, `docs/AI-SETUP.md`)**: Changed default `--scope` from `write` to `read`.

### Nit
- Removed dead `getActiveTheme` and `buildEnrichedState` from `src/main/main.js`.
- Removed unexposed `songs:import` IPC handler from `src/main/main.js` (REST/MCP `/songs/import` unchanged).
- Wrapped `decodeURIComponent` in `try/catch` in `src/main/api-server.js` -> `400` on malformed `%`.
- Pruned empty buckets in `createRateLimiter` in `src/main/api-server.js`.
- Replaced `this.setOutputDisplay(...)` in `src/main/commands.js` with named local function `setOutputDisplayCmd(...)`.

## Changed existing test assertions
- No existing test assertions were weakened or deleted.
- One test setup line in `tests/api-server.test.js` (`api-server openapi.json, every endpoint happy path + bad input, idempotent bootstrap, fake connector`) changed from sending `jlyccToken` over REST `PUT /settings` (now forbidden by spec) to setting `jlyccBaseUrl` over REST and `jlyccToken` via `commands.updateSettings({ jlyccToken: 'secret-val' }, { allowSensitive: true })`; the `assert.equal(settingsRead.json.settings.jlyccToken, '***')` assertion is unchanged.

## Tested
- `npm test`: **30 pass / 0 fail** (up from 26; added full OpenAPI scope loop test, REST security test covering traversal/symlink/oversize/generic parse error/unapproved `songsFolder`/masked `pairingCode`/forbidden settings/invalid `jlyccBaseUrl`/Host 421/401 audit/malformed URI, WS Origin rejection test, WS throttle test, and `wsEnabled === false` store default check).
- `npm run smoke`: **`SMOKE OK`**.
- Live E2E curl proof against Electron (`--user-data-dir <tmp> --api-enabled --api-port 18794`): appended to `docs/E2E-PROOF.md` (`## after gate round 1`). Confirmed `401` no token, `403` default read token on `POST /live/black`, `wsEnabled: false` and `pairingCode: '***'` in `GET /settings`, `400` on `PUT /settings` `apiAllowLan`, `400` on `POST /schedule/save` `../../etc/passwd`, `421` on bad `Host`, `200` on `POST /live/black` with explicit `write` token.
- Windows x64 dir zip rebuild (`CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --win dir --x64` + zip):
  - File: `dist/My-Worship-win-x64-dir.zip`
  - Size: `161311301` bytes (`154M`)
  - SHA-256: `a72eb733a10b18ee46ebda388b03ddfd79c0d1ac7a7a56c8c6d136746b0441fb`
  - Old `dist/JLY-Worship-*` artifacts removed.

## Commits (not pushed)
- `16e139f` fix: harden path safety, WS server, settings allowlist, and shared commands
- `25e9ff2` fix: single route table, Host 421 check, 401 audit log, URI try/catch, rate-limit cleanup
- `62f7582` refactor: route IPC/dialogs/MIDI through commands, drop dead code, default CLI token to read
- `dad807c` test: cover all OpenAPI scopes and gate round 1 security fixes
- `c49ce1b` docs: append E2E proof after gate round 1

## NOT tested
- Running the packaged `dist/win-unpacked/My Worship.exe` on a real Windows machine.
- Live `app.jlycc.org` HTTP calls (live API schema still unknown / intentionally stubbed).
- Multi-display fullscreen projector output and real hardware MIDI controller on stage.

RESULT: DONE
