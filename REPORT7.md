# REPORT 7: Windows CI test failures

Context: GitHub Actions `windows-latest` run `51247705468` failed 5 of 38 tests (tests 2–5 in `tests/ai-setup.test.js` and test 19 in `tests/media-path.test.js`) while macOS passed 38/38. No push performed.

## Fixed

1. **CRLF checkout / `\n` regex in `tests/ai-setup.test.js` (commit `00db35a`)**
   - Added `.gitattributes` with `* text=auto eol=lf` and binary rules for image/archive/executable/media/font extensions.
   - Updated `extractBlock` regex in `tests/ai-setup.test.js` from `\n` to `\r?\n`.
   - Checked other `src/` and `tests/` files for `\n` splitting/regexes: `src/core/lyrics.js:16` and `src/main/commands.js:103` already normalize `\r\n?` to `\n`; `src/core/schedule.js` parses JSON (whitespace-agnostic). No other changes needed.

2. **Windows drive-absolute media path rejection and prefix check in `src/core/validate.js` (commit `3ae34b2`)**
   - Root cause of test 19 failure: `validateMediaPath` ran `WINDOWS_DRIVE_RE` unconditionally and rejected valid drive-absolute paths inside `userData/media` (e.g., `C:\Users\RUNNER~1\...\media\bg.png`) before `resolveSafePath` could verify confinement. In addition, `resolveSafePath` used case-sensitive `startsWith` prefix checks instead of `path.relative`.
   - Added `isSubpath(rootPath, candidatePath, pathMod, caseInsensitive)` using `pathMod.relative` (rejecting `..` traversal, sibling prefix collisions like `media2` vs `media`, and cross-drive paths), case-insensitive on `win32`.
   - Added `WINDOWS_DRIVE_ABS_RE` (`/^[a-zA-Z]:[\\/]/`): drive-letter paths are still rejected unconditionally when `mediaDir` is unset, when `platform !== 'win32'`, or when drive-relative (`C:bg.png`). On `win32` with `mediaDir` configured, drive-absolute paths proceed to `resolveSafePath` and are accepted only if confined inside `mediaDir` after realpath/symlink/reserved-name checks.
   - Handled mismatched root vs target alias forms (e.g., 8.3 short name `RUNNER~1` vs `runneradmin`) in `resolveSafePath` by checking `lstatSync` (rejecting symlinks) and verifying `realpathSync(abs)` stays inside `rootReal`.
   - Added optional `platform`, `pathImpl`, and `fsImpl` injection parameters to `resolveSafePath` and `validateMediaPath` (defaults unchanged) to enable deterministic Windows-semantics unit tests on macOS.
   - Added unit test `validateMediaPath win32 semantics: accepts inside userData/media (8.3, case, separators), rejects escapes` in `tests/media-path.test.js`.

## Tested Counts

- `npm test` (macOS): **39/39 pass**, 0 fail (`tests/media-path.test.js` now includes the injected `win32` test).
- `npm run smoke` (macOS): **SMOKE OK**.
- CRLF proof (`docs/AI-SETUP.md` converted to `\r\n`, `node --test tests/ai-setup.test.js`, then restored cleanly): **5/5 pass**, 0 fail.

## NOT Tested

- Real Windows (`windows-latest`) runtime and NTFS behavior were **not** executed locally (macOS host only).
- Real Windows 8.3 short names, NTFS symlinks/junctions, and actual GitHub Actions checkout with `.gitattributes` are only verified by the injected `path.win32` + fake `fsImpl` unit tests on macOS and the temporary CRLF copy of `docs/AI-SETUP.md`.
- Real Windows `npm run smoke` and `npm run build:win` were not run.

## Changed Assertions (Before / After)

- Existing assertions weakened: **none**.
- Existing assertions changed: **none**.
- New assertions added in `tests/media-path.test.js` (`validateMediaPath win32 semantics`):
  - Before: no `win32`-injected test existed.
  - After: asserts acceptance for relative, 8.3 short-name absolute, long realpath absolute, mixed-case + forward-slash absolute (`resolvedPath` checked case-insensitively), nested subdirectory, valid media ID, and long-root with short-name target; asserts rejection for UNC (`\\`, `//`), extended-length device (`\\?\`), drive-relative (`C:bg.png`), outside path, sibling prefix (`media2` vs `media`), different drive (`D:`), traversal (`..\`, `sub\..\..\`), symlink (relative and absolute), and reserved name (`CON.png`).

RESULT: DONE
