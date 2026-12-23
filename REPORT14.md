# REPORT14 — Parity Round 4: All EasyWorship Sections + Dark Mode Only

Branch: `feat/android-remote` (local only; NOT pushed; `.build-briefs/` NOT staged).
App name: **My Worship** (no EasyWorship branding or watermark anywhere in `src/`).

## 1. Dark Mode Only
- Removed `body.light` CSS variables and all `body.light` overrides from `src/renderer/styles.css`.
- Removed `applyMode`, `m-set-mode` dropdown, `Switch to Light Mode` menu item, and `Interface Color` menu item.
- Added `migrateDarkOnlySettings()` in `src/core/layout.js` and enforced it in `src/db/store.js` (`getSettings` / `updateSettings`) and `src/main/commands.js`: any previously saved `"light"` themeMode is silently migrated to `"dark"`.
- Output content themes (including `clean-light`) remain user-defined per brief.

## 2. Section-by-Section Inventory

| Section | In EW screenshot/menu? | Ours before | Ours after | Status |
|---|---|---|---|---|
| Dark-only UI (no light toggle) | Boss order (overrides EW Light/Dark menu) | Dark + Light toggle | Dark only + migration | DONE |
| Top Toolbar (New, Open, Save, Web, Remote, Go Live, Alerts, Logo, Black, Clear, Live) | `live/live-ew-main.png`, `ew-panels-media1.png` | Present with inline SVGs | Kept, clean dark palette, no watermark | DONE |
| Resizable Splitters (Sched\|Prev\|Live, Prev/Live Output, Workspace\|Library) | `ew-panels-media1/2.png`, `ew-panels-resized.png` | Fixed CSS Grid | Interactive drag splitters, double-click reset, clamp to viewport, persisted | DONE |
| View-Mode Dropdowns (Schedule, Preview, Live) | `ew-ctx-1.png`, `ew-ctx-2.png` | Simple list/grid toggle | Schedule (`Large/Medium/Small/Summary View`), Preview/Live (`Large/Medium/Small/Ledger View` + `Show Text with Icon`), persisted | DONE |
| Layout Presets (Split, Combined, Live w/ Resource) + Reset Layout | `live-ew-menus.txt` (View) | Presets only | Presets drive splitters + `View -> Reset Layout` | DONE |
| Bottom Library Collapse/Expand Toggle | `ew-panels-resized.png` | Missing | `▾`/`▴` button at right of tabs row, persisted | DONE |
| Schedule Gear Menu (all items + Add Item submenu + disabled states) | `ew-schedule-gear-menu.png` | Basic menu | Full EW menu: Add Item submenu (Import Schedule, New Blank Pres, Browse Pres, Browse PowerPoint `.pptx`, Browse Media), Edit Item/Title/Note, Move Up/Down, Remove, Duplicate, Expand/Collapse All, Check Changes, Auto-Expand checkbox, Refresh Thumbnails | DONE |
| Expandable Schedule Rows (triangle, thumb, title, italic `notes`) | `ew-ctx-6.png` | Flat rows | Expandable triangle, mini thumbnail, title, italic note line, child slide rows | DONE |
| Sample Presentation `"Introduction"` + lower-third checkerboard + `00:05` badge | `ew-ctx-6.png` | None | Seeded offline in SQLite with own blue lower-third (`Speakers Name / Title`), auto-advance `00:05`, empty italic `Slide 2` | DONE |
| PowerPoint (`.pptx`) Import | `ew-schedule-gear-menu.png` | Not built | Pure-JS ZIP + XML text/image extractor (`src/core/pptx.js`), zero new deps | DONE |
| Media Tab Tree (`Videos`, `Images`, `Feeds`, `DVD`, `Audio`, `Premium Media`) + Sort Chips + Duration Badges | `ew-panels-media1/2.png`, `ew-panels-resized.png` | Flat All/Images/Videos/Audio | Full EW tree (`Feeds`, `DVD`, `Premium Media` disabled with offline/account reason), `Newest`/`Filters` chips, collection header/back arrow, duration badge & progress bar | DONE |
| Song Editor (`Song Editor - Untitled`) | `live/new-song-6104.png` | Simple form modal | Full EW shell: Title, import/print/spellcheck/undo icons, Text/Scripture/Shape/Media/Reflow, Format/Animate/Presentation, Words\|Slides tabs, `+` add row, 16:9 canvas + copyright strip, zoom slider + checker toggle, Apply/OK/Cancel + schedule checkbox | DONE (Format/Animate labeled unverified vs EW) |
| Theme Editor (`Theme Editor - Untitled`) | `ew-theme-editor.png` | Simple form modal | Full EW shell: Slides panel + Master card (`Genesis 1:1-2 (KJV)` superscript verses), Format/Animate/Presentation sub-panels, zoom slider, Apply/OK/Cancel | DONE (sub-dialogs labeled unverified vs EW) |
| Settings Dialog (Main/Alt/Foldback 6 tabs, Service Intervals, Slide Labels, Advanced) | `live/set-*.png` | 5 basic modal tabs | EW shell with left nav, 6 tabs on output categories, Service Intervals table, Slide Labels table, Advanced options, bottom-left preview box with `12, 5` badge | DONE (Scripture/Pres/Alerts/Transitions tabs labeled unverified — duplicate captures in ref) |
| File -> New submenu & Reports and Printing (4 print + 4 save) | `live-ew-menus.txt` | Single New + basic summary | Full New submenu (SongSelect disabled), 4 report types + Print + Save HTML/TXT | DONE |
| Profiles -> Utilities (Reset Theme, Rebuild Search, Clear Cache + Remote/API/MIDI/Connector) | `live-ew-menus.txt` | Partial | All offline utilities wired | DONE |
| Help -> Troubleshooting Logs + disabled online items | `live-ew-menus.txt` | Partial | Full submenu; Codec/Auto-report/Updates/Helper/Register disabled with offline reason | DONE |
| Video Output Transport (`Repeat`/`Play-once`/`Mute` states) | `ew-ctx-3..5.png` | Video marks/loop timeline present | Existing marks/loop timeline preserved; full EW volume dropdown icon unverified | UNVERIFIED vs EW |
| SongSelect / Register / Check for Updates / Background Helper / Feeds / DVD | `live-ew-menus.txt`, `ew-panels-media1.png` | Disabled/absent | Disabled with honest offline/account/hardware reason | NOT BUILT (requires account/network/hardware) |

## 3. Honest Visual Diffs (from viewing `ours4-*.png` vs EW references)
- Captured 8 Electron `capturePage()` PNGs under `xvfb-run -a` (1280×772, 0 renderer console errors):
  - `worship-reference/ours4-main.png`
  - `worship-reference/ours4-media.png`
  - `worship-reference/ours4-presentations.png`
  - `worship-reference/ours4-themes.png`
  - `worship-reference/ours4-gear-menu.png`
  - `worship-reference/ours4-song-editor.png`
  - `worship-reference/ours4-theme-editor.png`
  - `worship-reference/ours4-settings.png`
- Minor diffs observed:
  1. `ours4-media.png`: left tree initially highlights `Videos` while `mediaFilter` defaults to `'all'` (`All Media (0 Items)` header).
  2. `ours4-gear-menu.png`: `Add Item▸` right arrow sits tightly against the label (minor padding tweak).
  3. `ours4-settings.png`: bottom-left `Preview Output` checkbox from EW Settings footer is not yet wired to toggle live output preview.
  4. Main toolbar Remote icon uses clean inline SVG; live/preview Output strip volume slider dropdown from `ew-ctx-3..5.png` is not duplicated outside the video marks panel.

## 4. TESTED vs NOT TESTED
### TESTED
- `npm test`: **90 pass / 1 known fail** (`tests/ai-setup.test.js` `spawnSync ruby ENOENT`).
- `tests/parity4.test.js`: dark-only grep check, `light`→`dark` migration (helper + SQLite store), splitter clamping (800×600 & 2560×1440), presets, view-mode normalization, seeded `Introduction` presentation, `.pptx` XML text extraction, UI ID/watermark checks, `node --check` on all `src/**/*.js`.
- `tests/parity3.test.js`: zero EasyWorship branding in `src/`.
- `xvfb-run -a` Electron capture of all 8 views (`ours4-*.png`), visually inspected.

### NOT TESTED
- Multi-monitor physical output positioning & alpha channel hardware keying.
- Importing a real binary `.pptx` created in Microsoft PowerPoint (only synthetic XML run-text extraction unit tested).
- Interactive drag of splitters on macOS/Windows native builds (Linux Electron headless only).

RESULT: DONE
