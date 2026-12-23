# REPORT 6 — Gate Round 3 Should Fixes

## Fixed

1. **WS lockout DoS** (`485731d`)
   - `src/main/ws-server.js`: `triggerLockout()` no longer closes or clears `authedClients`. Already-paired sockets stay connected and continue sending commands and receiving state broadcasts during global lockout. New connections are rejected with `429 Pairing locked; re-enable in UI`, and unauthenticated already-open sockets are rejected and closed with `1008`.
   - `src/main/main.js`: `onLockout` keeps `wsServer` running and keeps the current `pairingCode` valid for already-paired remotes until the operator re-enables pairing. Added `ws:reenablePairing` IPC handler and `getWsInfo()` (including `lockedOut`) so re-enabling pairing rotates `pairingCode` via `crypto.randomInt(100000, 1000000)` and unlocks the server.
   - `src/main/preload.js`: exposed `reenableWsPairing`.
   - `src/renderer/app.js`: Remote Control (WebSocket) modal shows locked status, provides a **Re-enable Pairing & Rotate Code** button when locked, and only sends `pairingCode` on **Save & Restart** when the user edited it.
   - `tests/ws-server.test.js`: added test verifying paired client survives lockout, pairing code stays unrotated during lockout, new client is rejected with `429`, and re-enabling rotates the code (old code rejected, new code accepted).

2. **`mediaPath` and theme `bgImage` confinement** (`6550a27`)
   - `src/core/validate.js`: moved `resolveSafePath` and `WINDOWS_RESERVED_NAME_RE` into the shared validator and added `validateMediaPath(rawPath, { mediaDir, mediaIds, allowMissing })`.
     - Confines paths to `<userData>/media` using `resolveSafePath` (`realpathSync`, `lstatSync` symlink walk, Windows reserved names) or to valid media-library IDs.
     - Explicitly rejects UNC (`\\host\share`, `//host`), extended-length device paths (`\\?\`), URL schemes (`file:`, `http:`, `https:`, etc.), Windows drive-absolute paths (`C:\...`, `C:/...`), `..` traversal, null bytes, absolute paths outside `mediaDir`, and symlinks.
     - Updated `validateTheme(input, options)` to run `bgImage` through `validateMediaPath`.
   - `src/core/schedule.js`: updated `normalizeSlide`, `normalizeScheduleItem`, `serializeSchedule`, and `parseSchedule` to validate `slides[].mediaPath` via `validateMediaPath`.
   - `src/main/commands.js`: reused `resolveSafePath` and `validateMediaPath` from `src/core/validate.js`; added `mediaDir` parameter and `resolveMediaUrl()` (resolves media IDs and confines files inside `mediaDir` before calling `getFileUrl`). Enforced confinement in `saveTheme`, `buildScheduleItemFromInput` (covers REST `PUT /schedule`, `POST /schedule/items`, MCP via REST, and UI `schedule:add`), and `openScheduleFromPath`.
   - **Legacy `.jlyw` schedules with absolute or disallowed media paths**: **DROP with a clear warning message** (chosen over copy to prevent a malicious `.jlyw` file from exfiltrating local files or triggering SMB/NTLM on open). `openScheduleFromPath` passes `onInvalidMedia: 'drop'`, clears `mediaPath` and `mediaType` on offending slides, and returns `warnings: ["Dropped N slide media reference(s) outside userData/media."]`. `openScheduleDialog` surfaces the warning via toast.
   - `src/db/store.js`: forwarded optional `options` from `saveTheme(input, options)` to `validateTheme`.
   - `src/main/main.js`: passed `mediaDir: path.join(app.getPath('userData'), 'media')` to `createCommands`; `themes:pickBg` already copies picked images into `userData/media` and now returns the basename (`destName`) instead of the full absolute path.
   - `src/renderer/app.js`: adding a media library item to the schedule now references `m.id` instead of `m.filePath`.
   - Tests: added `tests/media-path.test.js` (4 tests covering every rejected form, valid in-root relative/absolute paths, valid media ID, `validateTheme`, `normalizeScheduleItem` rejection, and `parseSchedule` drop-with-warning) and added a REST integration test in `tests/api-server.test.js` covering `POST /themes`, `PUT /schedule`, `POST /schedule/items`, valid path/ID acceptance, and legacy `.jlyw` drop warning.

## Tested

- `npm test`: **38 / 38 pass** (0 fail, 0 skipped, 0 todo; `855.876667 ms`).
- `npm run smoke`: **`SMOKE OK`**.
- Build: `CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --win dir --x64` succeeded (unsigned, macOS host).
- Zip: `dist/My-Worship-win-x64-dir.zip` — **161314813 bytes (154M)**, SHA-256 `45c3e483af59b9e17cd2b3909e1d38b32e8bf9e76da92d4adb3ba2f88659be8c`.
- Delta diff: `/Users/rad/work/jlyw-delta.diff` (`git diff f6be3ec..HEAD`, **45K**).

## NOT tested

- Windows runtime behavior (executable launch, NTFS reserved names, SMB/NTLM rejection at OS level).
- Interactive click-through of the Remote Control modal's **Re-enable Pairing & Rotate Code** button and toast notification in Electron GUI.
- Separate MCP tool-level test for invalid `mediaPath` (MCP delegates directly to the tested REST endpoints).
- `git push` (explicitly prohibited).

## Changed assertions (before / after)

No existing assertions were removed or weakened. Only new test cases and assertions were added (`tests/ws-server.test.js`, `tests/media-path.test.js`, `tests/api-server.test.js`).

RESULT: DONE
