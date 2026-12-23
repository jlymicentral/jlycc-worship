# REPORT12 — EasyWorship 8 (Mac) 1:1 Parity Audit & Design Note

Branch: `feat/android-remote` (local only, do not push)
App name: **My Worship** (no EasyWorship name, logo, watermark, or EW-owned artwork anywhere)

## 1. Visual & Functional Diff List vs Reference Screenshots

| Area | Reference (`easyworship-main.png`, `ew-themes-scripture.png`, `ew-presentations.png`) | Current App | Fix Plan |
|---|---|---|---|
| **Window Title** | `EasyWorship - Default` | `My Worship` | Keep `My Worship - Default` (no EW branding) |
| **Top Toolbar** | Neutral dark gray gradient (`#4a4a4a -> #3a3a3a`); Left: `New ⌄`, `Open`, `Save`, `Web`, `Remote ⌄`; Right: `Go Live`, `Alerts ⌄`, divider, `Logo`, `Black`, `Clear`, `Live` (color bars) | Brand dot + emoji icons on left; Back, Go Live, Logo, Clear, Black, Output, MIDI, AI, Settings, Light on right | Replace with crisp inline SVG icons matching EW layout; move `Go Back` into Live pane header; add `Alerts ⌄` popover (text alerts, history, countdown); move MIDI/AI/Settings/Mode to menu bar (keep compact gear/overflow access in toolbar/menu) |
| **Color Palette** | Neutral charcoal grays (`#1e1e1e`, `#2a2a2a`, `#333333`, `#3e3e3e`, `#4d4d4d`, borders `#1a1a1a`/`#4a4a4a`) | Blue-tinted dark slate (`#1e1f22`, `#232428`, `#2b2d31`) | Switch CSS custom properties to neutral EW charcoal gray scale |
| **Pane Proportions** | Schedule ~24%, Preview ~54%, Live ~22% | Schedule 245px, Preview 1fr, Live 1fr | Set grid to `minmax(220px, 24%) 1fr minmax(250px, 22%)` |
| **Pane Headers** | Schedule: grid-view dropdown + gear dropdown; Preview: `Preview - <Title>` + list/grid dropdown; Live: `Go Back` button left + `Live - <Title>` + list/grid dropdown | Colored left border strips, text buttons (`Recent`, `Save As`, `⏮ Item`, `Item ⏭`, `Standby` badge) | Match EW header icons & dropdowns cleanly; keep Recent/Save As/Item nav/Cut/Copy/Paste/Del/All inside Schedule gear dropdown & context menus; add view-mode toggle (list vs grid) for Preview & Live |
| **Slide Rows** | Numbered column with mini-slide icon; dusty pink **Chorus** (`#8a5a6e`), steel blue **Verse** (`#4a628a`), muted red **Scripture** (`#8a4242`); selected row filled lighter warm gray (`#6d6d6d`) | Saturated `#8c3f62`/`#2f558c`, yellow/red border boxes | Match EW muted rose/blue/red headers + neutral selected row fill; add grid-card mode for Preview/Live slides |
| **Presentation Preview & Timeline** | Grid of slide thumbnail cards with top-left index, `00:05` duration badge + auto-advance arrow, blue caption bar when selected; Preview Output strip has seek slider, `0:00 / 0:05`, circular Play/Pause, `<<`/`>>`, auto-loop toggle, `<`/`>` | Text-only slide rows; no timer, no play/seek bar | Add `durationSec` & `autoAdvance` to presentation slides, PNG/JPG slide import, grid thumbnail view, live playback timer & seek slider in Preview Output strip |
| **Output Strips** | Clean `Preview Output` / `Live Output` header, 16:9 thumb (no watermark!), title, `Slide N of M`, `<` `>` | Matches structure; slightly smaller thumb & borders | Refine proportions, typography, border styling, and live-output thumbnail updates; ensure NO watermark |
| **Bottom Resource Bin Tabs** | `Songs`, `Scriptures`, `Media`, `Presentations`, `Themes`; active tab raised gray; right side `+` and `>` (go live) | Extra `Alerts & Clock` tab; blue underline active tab; `+ Song` button | 5 EW tabs (`Songs`, `Scriptures`, `Media`, `Presentations`, `Themes`), raised gray active tab, right `+` (quick add) and `▸` (go live/send to live); Alerts moved to topbar `Alerts ⌄` popover |
| **Songs Tab** | Left tree (`SONGS > All Songs`, `ONLINE > SongSelect`, `COLLECTIONS`, `MY COLLECTIONS`), footer `+ ⌄` / `⚙ ⌄`; right sortable table (`Title`, `Author`, `Copyright`), gray selected row, centered `N songs`, bottom-right list/grid toggle | Has tree + table, extra inline search bar & `Actions` column | Match EW tree + search input in sidebar, clean 3-column table (`Title`, `Author`, `Copyright`), row selection highlight, double-click/Enter/context-menu/drag-to-schedule |
| **Scriptures Tab** | Left tree (`Search`, version selector, book/chapter/verse picker); right verse table with **red selected row** | Single flat toolbar + input + result cards | Add left bible picker tree (version dropdown, book filter, chapter & verse picker), right searchable verse table with red selection row, drag-to-schedule & context menu |
| **Media Tab** | Left tree (`MEDIA > All Media / Images / Videos / Audio`, collections); right thumbnail grid with blue selected-card border | Flat button + horizontal cards | Add Media folder tree, audio file support (`.mp3`, `.wav`, `.m4a`, `.ogg`, `.flac`), thumbnail grid with blue selected-card border, footer count, drag-to-schedule |
| **Presentations Tab** | Left tree (`PRESENTATIONS > All Presentations`, collections); right thumbnail grid with blue selected-card border, footer `N presentations` | Horizontal text-only cards | Add left tree, thumbnail grid (showing first slide image/preview), blue selected-card border, PNG/JPG slide import, footer count |
| **Themes Tab** | Left tree (`THEMES > Song / Scripture / Presentation`, collections); right **37 theme thumbnail grid** with live preview text, footer `37 themes` | 4 basic color themes as flat cards | Ship **37 original generated-gradient themes** (CSS gradients, NO EW artwork), filter/scope by `Song`/`Scripture`/`Presentation`, create/edit/duplicate/delete/apply modal with bg color/gradient/image/video, font, shadow, alignment/position |
| **Drag & Drop + Context Menus** | Drag from library into Schedule, reorder in Schedule, right-click menus on Schedule/Slides/Library items | Only schedule reorder existed | Add HTML5 drag from Songs/Scriptures/Media/Presentations/Themes to Schedule, plus custom right-click context menu on schedule items, songs, media, presentations, themes |
| **Menus (`easyworship-menus.txt`)** | `My Worship`, `File`, `Edit`, `Live`, `Profiles`, `View`, `Window`, `Help` | `File`, `Edit`, `Live`, `View`, `Options` | Implement full offline menu bar (`My Worship`, `File`, `Edit`, `Live`, `Profiles`, `View`, `Window`, `Help`) including shortcuts and honest stub/status notes for online-only items |
| **Keyboard Shortcuts** | Menu & live accelerators (`Cmd/Ctrl+N`, `O`, `S`, `Shift+S`, `A`, `X`, `C`, `V`, `Enter` / `F5` Go Live, `Backspace` Go Back, `L` Logo, `B` Black, `C` Clear, Arrow/PageUp/PageDown) | Basic arrows + B/C/L | Wire full EW-compatible offline shortcuts (while ignoring typing inside inputs) |
| **Settings Dialog** | Tabbed Settings dialog | Single long scrolling modal | Convert Settings modal to clean tabs: `General`, `Displays`, `Live & Output`, `Remote`, `API & MIDI`, `AI` |

## 2. Reuse Map

- **Database & Validation**: reuse `src/db/store.js`, `src/core/validate.js` (extend `validateTheme` for `category`, `bgGradient`, `bgVideo`, `verticalAlign`, `padding`; extend `validatePresentation` for `mediaPath`, `mediaType`, `durationSec`, `autoAdvance`, `imageDataUrl`/`bgColor`; extend `store.addMedia` for `audio` type).
- **Presentation State**: reuse `src/main/state.js` (`goBack`, `liveHistory`, `alertText`, `countdown`), add `alertHistory` & `themeOverrides` by item type (Song/Scripture/Presentation) in renderer/settings without breaking existing API/WS state shape.
- **Defaults**: expand `src/core/defaults.js` with **37 original themes** using CSS `linear-gradient` / `radial-gradient` definitions (keeping `classic-dark`, `royal-blue`, `warm-sanctuary`, `clean-light` IDs intact for backward compatibility with existing tests/settings!).
- **IPC / Preload**: reuse `src/main/main.js` and `src/main/preload.js`, add minimal handlers for `presentations:importImages`, `media:pickVideo`, `themes:pickVideo`, `app:about`, `app:logs` (offline-safe).
- **Remote / AI / Security**: DO NOT modify `src/main/ai.js`, `src/main/api-server.js`, `src/main/ws-server.js`, `src/remote/index.html`, or `buildPairingQrBlock`/`buildRemoteInstructionsHtml`.
- **Icons**: 100% original inline SVGs in `src/renderer/icons.js` (or `app.js`), zero copied EW artwork.

## 3. EasyWorship Menu Items NOT Built (Honest Reason)

| Menu Item | Reason Not Built |
|---|---|
| `SongSelect` (Online) | Requires paid CCLI SongSelect cloud account & network access (offline brief) |
| `Check for Updates...` | Requires online update server (offline brief); shows offline status message |
| `Register Products...` | Commercial licensing not applicable to open church app **My Worship** |
| `Background Helper` | macOS system helper daemon for EW cloud sync; not needed offline |
| `Apple` menu (`About This Mac`, `System Settings…`, `App Store`, `Sleep`, `Restart…`, `Shut Down…`, `Lock Screen`, `Log Out`) | OS-level macOS system menu provided by the OS, not app code |
| `Services` / `Hide Others` / `Full Screen Tile` / `Remove Window from Set` | Platform-specific macOS window manager items; Electron roles used where supported |
| `Reports and Printing` (full CCLI reporting) | Offline placeholder dialog showing schedule summary / print view (`window.print()`) |
| `Profiles Manager...` (multi-user DB switching) | Offline dialog showing current `Default` profile (full multi-DB switching deferred) |

## 4. Verification Screenshots (1700×1000 xvfb)

Saved to `/home/rad-ubuntu/Projects/J-JLYCC/worship-reference/`:
- `ours-songs.png` — Songs tab, Chorus (pink) / Verse (blue) preview & live rows, 3-column sortable table, left tree, footer `3 songs`.
- `ours-scriptures.png` — Scriptures tab, Bible version selector + chapter picker + books tree, red selected verse row (`Genesis 1:1`), footer `5 verses`.
- `ours-media.png` — Media tab, `All Media / Images / Videos / Audio` folder tree, empty-state grid, footer `0 items`.
- `ours-presentations.png` — Presentations tab, slide card grid with `00:05` badge and blue caption bar (`Speakers Name`), Preview Output timeline with seek slider + `0:00 / 0:05` + circular Play button + `<<`/`>>` + auto-advance toggle + `<`/`>`.
- `ours-themes.png` — Themes tab with Scripture preview (muted red row), left tree (`Song / Scripture / Presentation`), **37 original generated-gradient theme cards** with live text preview and footer `37 themes`.

## 5. Honest Remaining Diffs vs Reference Screenshots

1. **Schedule header text**: Shows `Schedule — Sunday Service` when a title is set (reference shows plain `Schedule`). Minor, keeps service title visible.
2. **Toolbar icon shading**: Original inline SVGs match shape/color/position of reference icons; slightly flatter vector style than macOS raster icons.
3. **SongSelect / Online**: Disabled offline button (requires paid CCLI SongSelect cloud integration).
4. **Presentation slide auto-advance arrow icon**: Duration badge (`00:05`) is shown; mini play-arrow glyph inside the badge can be added later.
5. **Theme thumbnails**: Original CSS generated gradients (`linear-gradient` / `radial-gradient`) instead of photographic stock artwork (strictly no EW artwork copied).
6. **Media & Presentation empty/sample**: Real app starts empty until user imports files; screenshot captured Media empty state honestly.
7. **Menus on Linux**: Electron application menu renders in system/window menu bar (macOS renders in global top bar).

## 6. TESTED vs NOT TESTED

- **TESTED**:
  - `node --test tests/parity3.test.js` — 6/6 pass (37 unique themes, zero `easyworship` strings in `src/`, theme gradient/category/valign/padding validation, presentation timer/media fields, audio media type in SQLite store, DOM IDs for all 5 tabs & toolbar & timeline).
  - `npm test` — 70/72 pass; only failure is pre-existing `tests/ai-setup.test.js` (`Hermes YAML snippet parses cleanly`, `spawnSync ruby ENOENT` — `ruby` not installed on host). Zero regressions in all existing tests including `tests/android-remote.test.js`, `tests/api-server.test.js`, `tests/ws-server.test.js`, `tests/media-path.test.js`, `tests/ui-parity.test.js`.
  - `xvfb-run -a -s "-screen 0 1700x1000x24" ./node_modules/.bin/electron --no-sandbox . --smoke` — `SMOKE OK`.
  - Visual review of all 5 captured screenshots (`ours-songs.png`, `ours-scriptures.png`, `ours-media.png`, `ours-presentations.png`, `ours-themes.png`).
- **NOT TESTED**:
  - Real macOS native global menu bar & window controls (Linux host only).
  - Live projector secondary monitor fullscreen output.
  - Physical MIDI hardware input & live audio/video playback hardware decoding.
  - Interactive drag-and-drop / right-click mouse gestures via automated browser/CUA driver (wired and verified in code only).
  - `ruby` YAML check in `tests/ai-setup.test.js` (`ruby` binary missing).

RESULT: DONE
