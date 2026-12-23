# REPORT_INTEG — Integration Smoke Check (`integ`: lane2 + lane3 + lane4 + lane5 + lane12)

- **Worktree**: `~/Projects/J-JLYCC/my-worship-fs-int` (branch `integ`, NOT merged, NOT pushed)
- **Fix commit**: `fix(integ): add Edit button in Preview header to open Song Editor modal` (`src/frontend/components/show/Show.svelte`)
- **Screenshots**:
  - [fs-int-main.png](file:///home/rad-ubuntu/Projects/J-JLYCC/worship-reference/fs-int-main.png)
  - [fs-int-editor.png](file:///home/rad-ubuntu/Projects/J-JLYCC/worship-reference/fs-int-editor.png)
  - Reference: [live-ew-main.png](file:///home/rad-ubuntu/Projects/J-JLYCC/worship-reference/live-ew-main.png)

## Why Plain `npx electron .` Stayed on Splash

Running plain `electron .` without `NODE_ENV=production` tries to load `http://localhost:3000/` (`ERR_CONNECTION_REFUSED`). Additionally, first-run `settings.json` has `initialized: false` (welcome wizard) and empty shows/projects.
Launching cleanly past the splash requires:
1. `NODE_ENV=production`
2. `public/index.html` pointing to `./build/bundle.js` + `./build/bundle.css` (set by `scripts/postBuild.js`)
3. `XDG_CONFIG_HOME=/tmp/fs4-xdg` with `config.json` (`dataPath`, `loaded: true`) and `settings.json` (`initialized: true`, `disabledServers: { remote: false }`)

## Smoke Test Results

| Check | Result | Evidence |
|---|---|---|
| EW8 Top Toolbar (`New`, `Open`, `Save`, `Web`, `Remote`, `Go Live`, `Alerts`, `Logo`, `Black`, `Clear`, `Live`) | **PASS** | All 11 buttons found and clickable (`fs-int-main.png`). |
| 3-Column Grid (`Schedule` \| `Preview` \| `Live`) | **PASS** | `scheduleHeader: true`, `previewHeader: true`, `liveHeaderAfterGoLive: true`. Preview `Next` -> `2 / 3`, `Go Live` -> Verse 2 active in blue on Live column + `Live Output`. |
| 5 Bottom Library Tabs + `More ▾` | **PASS** | `["Songs", "Scriptures", "Media", "Presentations", "Themes"]` + `More ▾` (`["Audio", "Overlays", "Calendar", "Functions"]`). |
| Open Song -> Song Editor Modal -> Cancel | **PASS (after fix)** | Fixed merge interaction: `lane2` removed FreeShow's `Edit` top button, leaving no visible button to open `lane5`'s modal. Added compact `Edit` button in `Show.svelte` `Preview` header -> `editorModalVisible: true`, `fs-int-editor.png`, `editorClosedAfterCancel: true`. |
| Remote Server (`:5510`) | **PASS** | `ss -ltn` shows `*:5510` & `*:5511` listening; `fetch('http://localhost:5510/')` -> `HTTP 200`. |
| REST API Server (`:5506`) | **NOTE (off by default)** | `not_listening_or_err: fetch failed`. `startWebSocketAndRest` (`src/electron/utils/api.ts:105`) only starts when explicitly triggered via `Main.WEBSOCKET_START` in Settings (not auto-started on launch). |

## Remaining Visual Differences vs. `live-ew-main.png` (Honest List)

### Lane-1 Territory (NOT fixed here)
1. **Pink/magenta accent colors** remain on FreeShow-inherited inner controls (`+` FABs, `Import`/`+ New show` buttons, `ClearButtons` row icons, `ShowActions` arrows, slide selection border in `SlideEditor`).
2. **Splash image / first-run welcome** (FreeShow-style pink/dark splash when uninitialized).

### Minor Polish Differences
3. **Preview column inner chrome**: `Slides.svelte` shows a secondary `Amazing Grace +` sub-header and floating right-side pill (`<`, clock, grid) below `Preview - Amazing Grace`.
4. **Live column bottom clipping**: At 1280×800 height, the `ClearButtons` row slightly clips the bottom half of its icons below `Clear all` inside the right column.
5. **Songs table rows**: Headers show `Title | Author | Copyright`, while rows still render FreeShow's `ShowButton` (`Title` + `Today` modified date).
6. **Untranslated i18n category labels**: `category.all`, `category.presentation`, `category.song` shown in the isolated seed profile without a language pack.
7. **Inner Song Editor FABs**: `SlideEditor` keeps its bottom-left zoom magnifying glass and bottom-right magenta `+` button inside the modal canvas.
8. **Vite warning**: Unused `.right` CSS selector warnings in `Drawer.svelte` (cosmetic; build exit 0).

## TESTED vs NOT TESTED

- **TESTED**: Built app launch past splash, all 11 toolbar buttons, Preview/Live columns + slide advance + `Go Live`, toolbar `Black`/`Clear`/`Logo` clicks, 5 library tabs + `More ▾` menu, `Edit` -> `Song Editor` modal (with Verse 2 preserved) -> `Cancel`, Remote `:5510` HTTP 200, REST API `:5506` off-by-default check.
- **NOT TESTED**: `lane12` REST API `:5506` & MCP server enabled end-to-end with token auth, `Theme Editor` modal open/cancel, full `electron-builder` packaging, dragging `<Resizeable>` splitters, multi-display physical projector output.

RESULT: DONE
