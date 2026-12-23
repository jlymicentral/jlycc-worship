# Lane 9 Report — Listen (Offline Bible Verse Detection)

Branch: `lane9` (worktree `/home/rad-ubuntu/Projects/J-JLYCC/my-worship-fs-lane9`, base `56434d7`)

## Changes
- `src/frontend/components/drawer/bible/listenDetector.ts` (new): pure zero-dep TypeScript Bible reference detector ported from `jlycc-worship-remote/src/core/books.js` + `src/core/listen-detector.js`. Supports all 66 canonical Protestant books with English and Tagalog names/aliases, spoken English & Tagalog numbers, ordinal prefixes (`First`/`1st`/`Unang`), compact (`3:16`, `3:16-18`) and spoken ranges (`verses 16 to 18`, `talata 1 hanggang 6`), cue-phrase confidence boosting, and chapter/verse range sanity checks.
- `src/frontend/components/drawer/bible/listenModels.ts` (new): offline `whisper.cpp` model catalog (`tiny` ~75 MB, `base` ~142 MB, `small` ~466 MB) with HTTPS URL validation, SHA-256 checksums, and CPU/download size warnings.
- `src/frontend/components/drawer/bible/listenStore.ts` (new): Svelte store for Listen configuration (`alwaysAsk: true` default ON, `autoPreview: false` default OFF, `language: "both"`, `threshold: 0.65`), 20-line transcript ring buffer, 60s candidate dedupe, and pending Always-Ask prompt state.
- `src/frontend/components/drawer/bible/ListenSettings.svelte` (new): Settings > Listen UI with honest STT status check via existing FreeShow `Main.AI_GET_STATUS` (`SpeechToTextManager.ts`), Always-Ask / optional Auto-Preview toggles, mic device selector, language selector (`both`/`en`/`tl`), `whisper.cpp` model selector with size warning + SHA-256 checksum, and offline phrase tester.
- `src/frontend/components/drawer/bible/ListenPanel.svelte` (new): floating Listen panel (live transcript feed, candidate verse list with confidence, manual check input) + Always-Ask confirmation popup (`Show <Reference>?` with `Show` / `Skip`). Resolves verses through FreeShow's existing `resolveScriptureReference` helper into **Preview** (`openScripture`), never directly to Live.
- `src/frontend/components/settings/Settings.svelte`: mounted `ListenSettings` in `activeRail === "listen"`.
- `src/frontend/components/main/Top.svelte`: added minimal `Listen` toolbar toggle button next to `Remote` and mounted `<ListenPanel />`.
- `tests/listen-detector.test.mjs` (new): node unit tests with **45 positive phrases + 8 false-positive phrases (53 total)** from donor fixtures, out-of-range rejection, and model URL/SHA-256 validation.

## TESTED
- `node --test tests/*.test.mjs`: **9/9 pass** (including all 45 positive + 8 false-positive phrases in `listen-detector.test.mjs`).
- `npm run build`: **exit 0** (frontend, servers, electron prod tsc, postbuild).
- Remote `:5510`: **HTTP 200** while Electron app ran under `xvfb-run`.
- Real Electron UI run under `xvfb-run`:
  - Opened Settings > Listen (`CLICKED_LISTEN: true`).
  - Honest status displayed: `"Offline STT model not installed or not ready."`.
  - Ran offline phrase test `"turn to John chapter three verse sixteen"` -> `"Detected: John 3:16 (100%)"`.
  - Always-Ask popup rendered: `"Show John 3:16?"` with `Show` / `Skip` buttons.
- Screenshot saved:
  - `/home/rad-ubuntu/Projects/J-JLYCC/worship-reference/fs-lane9-settings-listen.png`

## NOT TESTED (Honest Environment Notes)
- **No `whisper` / `whisper-cli` binary or `*.bin` model is installed in this sandbox** (`which whisper whisper-cli main` returned none; no `*whisper*.bin` found under `/home/rad-ubuntu`). Live microphone speech-to-text transcription and word-error-rate accuracy were **NOT** tested and are **NOT** faked.
- End-to-end clicking `Show` in the popup with an installed FreeShow Bible database loaded in `/tmp/fs4-xdg` (test profile has songs only).
- Standalone `ListenPanel` screenshot after closing Settings (the top-right Always-Ask popup overlapped the `Open Listen Panel` button in the automated click script).

RESULT: DONE
