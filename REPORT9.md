# REPORT9: UI + Function Parity with EasyWorship 8 (Mac)

## DESIGN
- **Reuse map**:
  - `src/renderer/index.html:1`, `src/renderer/styles.css:1`, `src/renderer/app.js:1`: restructured into EW8 layout (top icon+label toolbar, Schedule | Preview | Live, output thumbnail strips, bottom library tabs with Songs left tree + sortable table).
  - `src/db/store.js:36`: reused existing SQLite store; added `copyright` column (with `PRAGMA table_info` migration) and `collections` table.
  - `src/core/validate.js:230`: extended `validateSong` with optional `copyright`; added `validateCollection`.
  - `src/core/schedule.js:125`: reused `serializeSchedule` inside new `serializeStandaloneSchedule` (embeds media inside `mediaDir` as base64 data URIs or records in `missingMedia`).
  - `src/core/recent.js:1`: extracted pure `pushRecentFile(list, filePath, max = 8)` helper; reused by `src/main/main.js`.
  - `src/core/defaults.js:98`: added `layoutMode: 'split'` and `accentColor: '#3b82f6'`.
  - `src/main/state.js:12`: added bounded `liveHistory` stack (50) + `goBack()` / `back` command + `canGoBack` snapshot flag.
  - `src/main/commands.js:81`: allowed validated `layoutMode`/`accentColor` in `updateSettings`; exposed `listCollections`/`saveCollection`/`deleteCollection`.
  - `src/main/preload.js:15`: exposed `closeSchedule`, `exportStandaloneSchedule`, collections CRUD, and `onEditAction`.
  - `src/main/main.js:1`: expanded native menu (`File`, `Edit`, `Live`, `View`, `Options`), added IPC handlers for collections, close schedule, standalone export, and kept all existing path-confinement security logic untouched.
- **NOT built** (per brief): Online SongSelect (disabled placeholder only), Profiles Manager, licensing/registration, auto-update, Reports & Printing.

## Round 1 (UI) — Commit `f1b8058`
- Top toolbar: EW-style icon+label buttons (`New`, `Open`, `Save`, `Web`, `Remote`) + live controls (`Back`, `Go Live`, `Logo`, `Clear`, `Black`, `Output`, `MIDI`, `Settings`, `Light/Dark`).
- Schedule | Preview | Live layout: numbered vertical slide rows with color-coded section headers (Chorus pink, Verse blue, Bridge teal, Intro purple, Outro amber, Pre-Chorus violet).
- Preview & Live output thumbnail strips underneath with `Slide N of M` counter and `<` / `>` navigation buttons.
- Bottom library: Songs tab split into left tree (`SONGS`, `ONLINE` disabled, `COLLECTIONS`, `MY COLLECTIONS`) + sortable `Title`, `Author`, `Copyright` table + `N songs` footer. Kept `Scriptures`, `Media`, `Presentations`, `Themes`, `Alerts & Clock`.
- Dark theme default, Light toggle preserved.

## Round 2 (Offline Functions + Polish)
- Schedule: Open Recent (last 8, deduped), Save As, Close Schedule, Export Standalone Schedule (single JSON embedding resolved media as data URIs and listing missing/oversized media).
- Live: `Go Back` history stack (`back`/`goBack` command, toolbar + menu), `Show Live Output` toggle.
- View: `Preview and Live` (`split`), `Preview and Live Combined` (`combined`), `Live with Resource Preview` (`live-resource`), persisted; `Interface Color` accent picker, persisted.
- Edit: `Cut`, `Copy`, `Paste`, `Delete`, `Select All` for schedule items (toolbar buttons + native Edit menu).
- Library: Song `copyright` field (with backward-compatible migration), `Collections` + `My Collections` CRUD persisted in SQLite, sortable `Title`/`Author`/`Copyright`, song count footer.
- Settings modal: Theme Mode, Layout Mode, Interface Color, Output Display picker, Set Logo, Export Standalone Schedule (zero dead controls).
- Visual fix after screenshot review: scaled thumbnail stage font size (`5px–8px`) so slide text fits inside the `112px` EW-style output thumbnail.

## Verification
- **TESTED**:
  - `npm ci`: exited 0 (285 packages).
  - `npm test`: **43/44 pass** (baseline was 38/39; +5 new tests in `tests/ui-parity.test.js` covering `pushRecentFile`, `copyright` + legacy migration + collections CRUD, `goBack` history, `serializeStandaloneSchedule`, and `layoutMode`/`accentColor` validation). Only failure is pre-existing `tests/ai-setup.test.js:114` (`spawnSync ruby ENOENT`).
  - `xvfb-run -a npx electron . --smoke --no-sandbox`: `SMOKE OK` (exit 0).
  - Headless screenshot captured with `xvfb-run` + `scrot` and inspected visually: confirmed toolbar, native menu, Schedule panel, Preview color-coded numbered `Verse 1..4` rows, Songs tree + table + footer. Found & fixed oversized thumbnail text in `applyStageTheme`.
  - Security: `src/core/validate.js` path-confinement helpers and CI files untouched.
- **NOT TESTED**:
  - Live multi-monitor Output Window positioning (headless Xvfb has 1 virtual display).
  - Post-fix re-screenshot of the scaled thumbnail font size (one-line formula tweak in `src/renderer/app.js`).
  - Interactive manual click-through of Cut/Copy/Paste, standalone export save dialog, and collection creation inside a real desktop session.
  - `tests/ai-setup.test.js:114` Hermes YAML check (missing `ruby` in container).

RESULT: DONE

---

## AI Quick Connect (Google Cloud JSON -> Vertex AI / Gemini)

### DESIGN
- **Reuse map**:
  - `src/main/ai.js`: pure Node (`node:crypto`, `node:fs`, `node:path`, global `fetch`) — validates service-account JSON (<=20 KB, `service_account`, `project_id`, `client_email`, PEM `private_key`, `token_uri == https://oauth2.googleapis.com/token`), builds RS256 JWT assertions, exchanges & caches OAuth tokens until 60s before expiry, encrypts credentials with Electron `safeStorage` into `userData/ai-service-account.enc` (`O_NOFOLLOW`, `0o600`; refuses plaintext if `safeStorage` unavailable), returns only `{ connected, project_id, client_email_masked, region, model }`.
  - `src/main/ai-skills/`: 5 bundled skills (`song-slides`, `scripture-finder`, `announcement-writer`, `lyric-translate`, `service-planner`), each with `SKILL.md` guardrails + strict `handler.js` validator/applier calling existing `commands.saveSong`, `commands.lookupScripture`, `commands.setAlert`, `commands.addScheduleItem`, and `commands.listSongs`.
  - `src/main/main.js` & `src/main/preload.js`: added only the 5 requested IPC channels (`ai:connect`, `ai:status`, `ai:test`, `ai:disconnect`, `ai:run`) exposed via `window.jly.{aiConnect,aiStatus,aiTest,aiDisconnect,aiRun}`.
  - `src/renderer/index.html`, `src/renderer/styles.css`, `src/renderer/app.js`: added **AI Quick Connect** section inside Settings modal (drag-drop + Choose JSON, region/model defaults `us-central1`/`gemini-2.5-flash`, status badge, Test, Disconnect) and toolbar `AI` button opening the **AI Assistant** modal (skill selector, input box, Run disabled with hint when disconnected, preview box, Confirm & Apply / Discard).
  - `scripts/ai-smoke.js` + `package.json`: added `npm run ai:smoke -- <path.json> [region] [model]` (prints only HTTP status + first 80 chars).
- **NOT built** (per brief): OAuth user login, other AI providers, streaming responses.

### Verification
- **TESTED**:
  - `rtk npm test`: **47/48 pass** (+4 new tests in `tests/ai-quickconnect.test.js` covering JSON validation, RS256 JWT header/claims/signature verification with generated RSA key, token cache & expiry + mocked fetch lifecycle + `safeStorage` refusal + `private_key` exclusion, skill malformed JSON rejection, and `scripture-finder` dropping refs not in local Bible). Only failure is pre-existing `tests/ai-setup.test.js:114` (`spawnSync ruby ENOENT`).
  - `xvfb-run -a npx electron . --smoke --no-sandbox`: `SMOKE OK` (exit 0).
  - No new npm dependencies added; `.build-briefs/` not staged.
- **NOT TESTED**:
  - Live Vertex AI API call (no real Google Cloud service-account JSON available in container). Run `npm run ai:smoke -- <path.json>` with a real key to verify live connectivity.
  - Interactive manual drag-drop and OS keychain (`safeStorage`) round-trip inside a real desktop session.
  - `tests/ai-setup.test.js:114` Hermes YAML check (missing `ruby` in container).

RESULT: DONE
