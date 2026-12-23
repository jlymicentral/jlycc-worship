# Lane 11 Report — EW Workflow Extras (Section A items 1, 2, 3, 5, 6, 9, 11, 12)

Branch: `lane11` (worktree `/home/rad-ubuntu/Projects/J-JLYCC/my-worship-fs-lane11`, base `e3ce0c3`)

## Item Status
| # | Item | Status | Notes |
|---|------|--------|-------|
| 1 | File menu: Export Standalone Schedule + Open Recent | **DONE / ALREADY-IN-FREESHOW** | FreeShow already has `exportProject` (`src/frontend/components/export/project.ts`) which bundles project, shows, and media files. Enabled `Export Standalone Schedule` (`export_standalone`) and `Open Recent` (`open_recent`) with pure helper `ewExtrasCore.ts` (`addRecentSchedule`, `normalizeRecentList`, `buildStandaloneManifest`, `parseStandaloneManifest`). |
| 2 | Live menu: Go Back (previous slide) | **DONE** | Enabled `Go Back` (`live_go_back`) in `menuTemplate.ts` and wired previous-slide decrement on active output in `menuClick.ts`. |
| 3 | View menu: Preview and Live Combined, Live with Resource Preview | **DONE** | Enabled `Preview and Live`, `Preview and Live Combined`, and `Live with Resource Preview` layout toggle actions backed by `viewLayoutMode` store (layout state toggle + toast). |
| 5 | Profiles Manager + Add/Remove Demo Data | **ALREADY-IN-FREESHOW / DONE** | `Profiles Manager...` (`open_profiles`) already opens Settings > Profiles. Added `Add/Remove Demo Data...` (`toggle_demo_data`) with confirm dialog toggling a removable `"Demo Schedule"` project. |
| 6 | Utilities: Reset Songs to Default Theme, Rebuild Search Keys, Clear Thumbnail Cache | **DONE** | All 3 enabled under `Profiles > Utilities` with confirm dialogs: `util_reset_songs_theme` clears per-song template overrides; `util_rebuild_search_keys` recomputes normalized search keys via `rebuildSearchIndex`; `util_clear_thumbnails` clears `mw_thumb_cache` and opens info modal. |
| 9 | Settings: Service Intervals + Slide Labels | **ALREADY-IN-FREESHOW** | `Settings.svelte` lines 253 (`service_intervals`) and 269 (`slide_labels`) already implement both rails. |
| 11 | PowerPoint `.pptx` import in Presentations tab | **ALREADY-IN-FREESHOW** | FreeShow already ships `src/frontend/converters/powerpoint/powerpointImporter.ts` and `PowerPointHelper.ts`. Donor `jlycc-worship-remote/src/core/pptx-import.js` does not exist. |
| 12 | Help: Getting Started + Troubleshooting logs | **DONE** | Enabled `Show Getting Started...` (`getting_started`) and all 4 `Troubleshooting Logs` submenu items (`log_video`, `log_powerpoint`, `log_autoreport`, `log_general`) using `EwExtrasModal.svelte` with our own My Worship offline text (zero FreeShow/EasyWorship branding). |

## Changes
- `src/frontend/utils/ewExtrasCore.ts` (new): pure zero-dep helpers for recent schedule list (dedupe, newest-first, cap 10), standalone schedule manifest export/import validation, normalized search key rebuild, and offline troubleshooting log content.
- `src/frontend/components/main/popups/EwExtrasModal.svelte` (new): dark offline modal for Getting Started, Troubleshooting Logs, and utility info dialogs + module-exported `ewModalStore` and `viewLayoutMode`.
- `src/electron/utils/menuTemplate.ts`: enabled items 1, 2, 3, 5, 6, 12.
- `src/frontend/components/context/menuClick.ts`: wired handlers for `open_recent`, `export_standalone`, `toggle_demo_data`, `util_reset_songs_theme`, `util_rebuild_search_keys`, `util_clear_thumbnails`, `live_go_back`, `view_preview_live`, `view_combined`, `view_live_resource`, `getting_started`, `log_video`, `log_powerpoint`, `log_autoreport`, `log_general`.
- `src/frontend/components/main/Top.svelte`: mounted `<EwExtrasModal />` once (3 lines).
- `tests/ew-extras.test.mjs` (new): unit tests for recent schedules list, standalone manifest roundtrip validation, search index rebuild, and zero FreeShow/EasyWorship branding in troubleshooting content.

## TESTED
- `npm run build`: **exit 0** (frontend, servers, electron prod tsc, postbuild).
- `node --test tests/*.test.mjs`: **20/20 pass** (including 4 new `ew-extras` tests, 5 `presenter-share` tests, 5 `video-marks` tests, 3 `api-mcp` tests, 3 UI parity tests).
- Remote `:5510`: **HTTP 200** while Electron ran under `xvfb-run`.
- Real Electron UI run under `xvfb-run`: main window and Presentations tab rendered cleanly.
- Screenshots saved:
  - `/home/rad-ubuntu/Projects/J-JLYCC/worship-reference/fs-lane11-main.png`
  - `/home/rad-ubuntu/Projects/J-JLYCC/worship-reference/fs-lane11-presentations.png`

## NOT TESTED
- Clicking each native OS menu bar item interactively under headless Xvfb (menu actions are wired via `menuTemplate.ts` -> `menuClick.ts`).
- Full disk-level thumbnail file deletion for Electron's native thumbnail cache folder (currently clears localStorage cache key and shows confirmation dialog).
- Importing an actual `.pptx` presentation file into a populated profile.

RESULT: DONE
