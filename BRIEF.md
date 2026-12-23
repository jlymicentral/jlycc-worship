# BRIEF: JLY Worship - Windows desktop app (Phase 1)
Repo dir: ~/work/jly-worship (git init, branch main, commit per deliverable). DO NOT PUSH. No GitHub.
Compute is this Mac. Use `rtk` prefix if available. Terse output.

## Goal
Clean-room worship presentation app "JLY Worship" for JLYCC church, similar in WORKFLOW to EasyWorship. Do NOT copy any EasyWorship code, assets, branding, icons or file formats. Own UI, own names.
Target: Windows installer (.exe). Stack: Electron + vanilla HTML/JS/CSS, SQLite via better-sqlite3 (or node:sqlite if Electron's node has it - pick the one that builds cleanly on win), no frontend framework.

## DESIGN FIRST (before code)
Write docs/DESIGN.md (10-20 lines): reuse map, single source of truth per rule, modules + one job each, DB behind one seam, extension point, what is NOT built. Then build.

## Phase 1 features (all required)
1. 3-panel layout: Schedule (left), Preview (middle), Live (right), Resource bin (bottom tabs: Songs, Scriptures, Media, Presentations, Themes). Dark/light toggle (View menu).
2. Songs: New Song editor (title, author, lyrics with blank-line = new slide, verse/chorus labels). Search. Pure function parseLyrics(text)->slides[] with unit tests.
3. Scriptures: search box accepting "John 3:16", "Jn 3:16-18", "1 Cor 13:4-7", also Tagalog book names. Verse list -> slides. Bundle KJV and Ang Dating Biblia ONLY if verified public domain; fetch from a reputable public-domain source, record source + license in docs/BIBLES.md. If a version cannot be verified, do not ship it; ship loader for user-supplied JSON instead and say so in the report.
4. Schedule: add item (song/scripture/media/presentation), reorder (drag or up/down), remove, save/open as .jlyw JSON file (shareable between computers), recent files.
5. Live control: click slide -> output; buttons + hotkeys: Logo, Black, Clear, Next/Prev slide (arrows/PageDown/PageUp), Next/Prev schedule item.
6. Output window: fullscreen on chosen display (Options -> output monitor dropdown, uses Electron screen API), text auto-fit, themes (font, size, color, background color or image), logo image setting. Works on a single display too (windowed fallback).
7. Themes: basic editor (background color/image, font family/size/color, shadow, alignment), applied to preview and output.
8. Media tab: import images (and video as background file) into library; show image full-screen live. Video playback minimal (HTML5 video) - mark as basic.
9. Presentations: simple slide list editor (text slides) - basic is fine.
10. Alerts: type a short message -> overlay on output; Clear alert. Countdown clock: set minutes -> overlay on output.
11. Local WebSocket server (ws, port 8765, configurable) with pairing code and JSON commands {next,prev,nextItem,prevItem,clear,logo,black,getState}. Phase 2 Android remote will use it. Needs tests with a fake client. Bind LAN, require pairing code.
12. Windows installer: electron-builder NSIS (.exe), product name "JLY Worship", app id org.jlycc.jlyworship, own simple icon (generate a plain one, no EasyWorship artwork). Try building from this Mac. If NSIS cannot build on Mac (wine needed), ALSO add .github/workflows/build-win.yml (windows-latest) and produce at least `electron-builder --win dir` + zip as proof. State exactly which artifact you really produced.

## Tests (must run and be green, paste counts)
- node:test unit tests: parseLyrics, scripture reference parser (EN+Tagalog names, ranges, errors), schedule save/load round trip, websocket commands + wrong pairing code rejected.
- Smoke: launch Electron headless-ish (xvfb not available on mac: use a `--smoke` flag that creates windows, loads, exits 0 after 3 s) and run it.

## Constraints
- Clean code: DRY/KISS/SOLID, one module per job, DB behind one seam, validate all IPC and WS input (trust boundary), contextIsolation true, nodeIntegration false, preload bridge.
- No secrets, no network calls except Bible source download at build/dev time (not at runtime).
- shortcut comments `shortcut: <limit>, <when to upgrade>` where applicable.
- Untested items must be listed honestly. Never write PASS for something not run.

## FINAL REPORT (write to ~/work/jly-worship/REPORT.md, end with `RESULT: DONE` or `RESULT: BLOCKER <why>`)
Sections: Built, Tested (command + counts), NOT tested, Artifacts (absolute paths + sizes + sha256), Bible sources/licenses, Assumptions.
