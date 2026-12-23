# REPORT5 — QA Gate Round 2 Fixes

Repo: `/Users/rad/work/jly-worship` (branch `main`, NOT pushed).
Commits:
- `8992a53` — `fix: ignore untrusted setSchedule filePath, harden file I/O (O_NOFOLLOW, reserved names), relative save path, 6-digit pairing code`
- `08cab7a` — `fix: add global WS pairing failure lockout with code rotation and failedAttemptsByIp cleanup timer`
- `d957455` — `fix: cap audit_log at 5000 rows and coalesce repeated 401 audit entries per IP within 60s`
- `8e12611` — `test: cover N1, reserved names, mid-path symlink, relative save, WS origin/lockout, audit retention and 401 coalescing`

## Fixed per finding

### Must
- **N1 (`setSchedule` trusted `input.filePath`)**: Fixed in `src/main/commands.js` (`setSchedule`). Now always passes `''` to `presState.setSchedule({ title, items }, '')`; `filePath` is never accepted from REST/MCP/WS callers and is only set by save/open dialogs or `openScheduleFromPath`. Added regression test: `PUT /schedule` with `filePath` outside root -> stored `filePath` is `''`, and trusted `saveScheduleToPath('', { trusted: true })` throws and does not write the target file.

### Should
- **WS global failed-attempt cap + lockout + code rotation**: Fixed in `src/main/ws-server.js` and `src/main/main.js`. Added `maxGlobalFailedAttempts` (default `20` across all IPs within `throttleWindowMs = 60_000`). On cap, `lockedOut = true`, connected clients closed with `1008`, `verifyClient` rejects with `429 Pairing locked; re-enable in UI`, and `onLockout` in `main.js` sets `wsEnabled: false`, rotates `pairingCode` via `crypto.randomInt(100000, 1000000)`, broadcasts settings, and stops the WS server until the operator re-enables it in the UI.
- **Audit retention + 401 coalescing**: Fixed in `src/db/store.js` and `src/main/api-server.js`. `store.logAudit` caps `audit_log` to `MAX_AUDIT_ROWS = 5000` by pruning oldest rows on insert (`DELETE FROM audit_log WHERE id <= (SELECT id FROM audit_log ORDER BY id DESC LIMIT 1 OFFSET 5000)`). `api-server.js` tracks `recent401ByIp` and coalesces repeated 401 audit rows per IP within `60_000` ms.

### Nits
- **TOCTOU (`O_NOFOLLOW` + `fstat` on open handle)**: Added `readFileNoFollow` and `writeFileNoFollow` helpers in `src/main/commands.js` using `fs.constants.O_NOFOLLOW || 0`, `fs.fstatSync(fd)` checks for regular file and byte limit, and reading/writing directly via the open descriptor. Used in `openScheduleFromPath`, `saveScheduleToPath`, and `importSongsFromFolder`.
- **Windows reserved device names**: `resolveSafePath` in `src/main/commands.js` now rejects any path segment matching `/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i`.
- **Approved songs roots error text**: Updated `resolveApprovedSongsDir` in `src/main/commands.js` to state `userData/songs directory` (removed inaccurate "configured in Options" wording).
- **Relative save path in REST response**: `saveScheduleToPath` in `src/main/commands.js` returns `path.relative(rootReal, finalPath)` when `trusted === false` (desktop dialog keeps absolute path for `addRecentFile`).
- **WS `failedAttemptsByIp` cleanup timer**: Added periodic `setInterval(pruneAllFailed, cleanupIntervalMs)` (default `60_000` ms, `.unref()`'d) cleared in `stop()`.
- **Pairing code >= 6 digits**: `updateSettings` in `src/main/commands.js` now enforces `/^\d{6,20}$/` and throws `Pairing code must be at least 6 digits.` Updated UI label in `src/renderer/app.js` to `Pairing Code (min 6 digits)`.
- **Missing test gaps**: Added tests for N1, WS default empty allowlist with `Origin: null` and `Origin: file://`, symlinked folder mid-path (save & open), REST save with absolute path inside root returning relative path, Windows reserved names, pairing code 6-digit validation, WS global lockout + `onLockout` + unlock, audit 5000-row retention, and 401 coalescing.

## Changed existing assertions
No existing assertion was weakened or deleted. One existing assertion was tightened:
- `tests/api-server.test.js` (401 audit check):
  - Before: `const entry401 = audit.find((a) => a.status === 401 && a.path === '/state');`
  - After: `const entries401 = audit.filter((a) => a.status === 401 && a.path === '/state'); assert.equal(entries401.length, 1, 'expected repeated 401s from same IP within 60s to coalesce'); const entry401 = entries401[0];`

## Tested
- `npm test`: **32 pass, 0 fail** (32 tests, 0 skipped, 0 todo, 841.73 ms).
- `npm run smoke`: **SMOKE OK** (exit 0).
- Rebuild: `CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --win dir --x64` succeeded (exit 0).
- Artifact zip: `dist/My-Worship-win-x64-dir.zip`
  - Size: `154M` (`161312652` bytes)
  - SHA-256: `d976dea1eb3ff7367b00b2e52e6be32d382cf6dbe61f7b65fc36882cf158d77e`
- Delta diff written to `/Users/rad/work/jlyw-delta.diff` (`git diff 1d065c1..HEAD`).

## NOT tested
- Running the rebuilt `dist/win-unpacked/My Worship.exe` on Windows hardware.
- Real Windows filesystem enforcement of `O_NOFOLLOW` (constant is `0` on Windows; path-walk `lstatSync` + reserved-name regex still protect there).
- Interactive UI click-through of the WS lockout toast and re-enable workflow in a live Electron window (covered at server/callback unit level).

RESULT: DONE
