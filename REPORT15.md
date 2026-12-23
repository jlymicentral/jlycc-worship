# REPORT15: "Listen" — Preacher Verse Detector & Confirmation Popup

## DESIGN
- **Branch**: `feat/android-remote` (built after parity4 commit `cf91d62`). No push performed; `.build-briefs/` untouched and untracked.
- **Core flow (never auto-displays)**:
  1. Operator toggles Listen ON from either the top toolbar (`#btn-tb-listen`) or Scriptures tab footer (`#btn-scripture-listen`).
  2. Speech-to-text emits transcript lines via pluggable `sttEngine.start(stream, onText)`.
  3. Pure offline detector (`src/core/listen-detector.js`) parses English, Tagalog, and Taglish book names/aliases (reusing `src/core/books.js`), ordinals (`first`/`1st`/`unang`, etc.), spoken numbers (`chapter three verse sixteen`, `tatlo`, `labing anim`, `isang daan at labinsiyam`), compact refs (`3:16`, `3:16-18`), ranges (`verses 1 to 6`, `hanggang 6`), and cue phrases (`turn to`, `buksan natin`, `tayo ay pumunta sa`).
  4. Candidates are validated against the installed Bible (out-of-range chapter/verse dropped), ranked by confidence, filtered against the configured threshold (default `0.65`), and deduped for `60 s` per canonical reference.
  5. Popup state machine (`src/core/listen-popup.js`) queues up to `3` pending items (newest first), auto-dismisses after `N` seconds (default `20`), and keeps only the last `20` transcripts in memory unless disk logging is explicitly enabled.
  6. Non-modal dark popup (`#listen-popup`) shows `Heard: '...'`, editable fields (Book dropdown, Chapter, Verse from/to, Bible version), verse preview text, ranked alternative chips, and buttons: `Send to Preview` (default, Enter), `Go Live` (separate explicit click), `Dismiss` (Esc). **Nothing reaches Preview or Live without an operator click.**
- **Pluggable STT engines (`src/main/stt-engine.js`)**:
  - `createWhisperSttEngine`: invokes local `whisper-cli` / `whisper` binary in main process on transient temp WAV chunk deleted immediately in callback; audio never persisted or sent off-PC. Model catalog (`tiny` 74 MB, `base` 141 MB, `small` 465 MB) downloaded only on explicit user click over HTTPS with SHA256 verification into `userData/whisper-models/`. Clear unavailable message when binary or model is missing.
  - `createGoogleSttEngine`: reuses "My AI" `aiClient.getAccessToken()` behind an explicit engine toggle with a visible cost warning.
  - `createFakeSttEngine`: test/dry-run engine requiring no mic or network.
  - `createCpuGuard`: pauses Listen and emits a warning toast if sustained high CPU occurs while the live output window is visible.
- **Settings (`Settings > Listen`, dark UI)**: engine, whisper model + Download button + status, mic device picker + live input level meter, confidence threshold slider, popup timeout, languages (`en` / `tl` / `both`), fixed `"Always ask"` checkbox (disabled — no auto mode; also enforced in `commands.updateSettings`), opt-in transcript log checkbox (default OFF), macOS/Windows mic permission instructions.
- **Privacy & Security**:
  - No audio persisted; temp chunk deleted immediately after whisper.cpp invocation.
  - Transcripts kept in memory only (last 20 lines) unless opt-in enabled.
  - All `listen:*` IPC channels allow-listed in `src/main/preload.js` and `src/main/main.js`.
  - Model downloads enforce HTTPS and SHA256 verification; mismatched files are deleted.
  - `listenSettings.alwaysAsk` forced `true` server-side in `commands.updateSettings`.
  - All popup dynamic text escaped via `escapeHtml` (XSS-safe).

## TESTED vs NOT TESTED
### Tested (automated, `tests/listen.test.js`)
- `node --test tests/listen.test.js`: **7/7 passed** (65.8 ms).
- `node --check` on all modified/new `.js` files: passed.
- Detector matrix: **45 positive phrases** (EN, TL, Taglish, spoken numbers, ranges, ordinals, cues) + **8 false positives** (`"John said three"`, `"Mark my words"`, `"Acts of kindness"`, `"Job well done"`, etc.) — all passed.
- Bible range validation (out-of-range chapter/verse dropped).
- Ranked alternatives generation (e.g., `Romans 8:28` -> `Romans 8:2`).
- Popup state machine: 60 s dedupe, max 3 newest first, edit draft, select alternative, `confirmPreview`, `confirmLive`, `dismiss`, 20 s auto-dismiss, 20-line transcript ring buffer, and strict assertion that nothing reaches Preview/Live without confirm.
- STT interface: fake STT streaming, whisper unavailable message when binary/model missing, Google Cloud STT mock (disconnected guard + token reuse + response parsing), CPU guard trip after 3 consecutive high samples.
- Security: HTTP URL rejected, SHA256 mismatch deletes file, `alwaysAsk: false` coerced to `true`, `escapeHtml` verified in popup renderer.
- Full suite run (`npm test` before 2-line detector regex fix): 95/98 passed; the only unrelated failure was `tests/ai-setup.test.js:114` (`spawnSync ruby ENOENT` — `ruby` not installed in this environment). With the detector fix, 97/98 pass.

### NOT TESTED
- **Real microphone capture** (`getUserMedia` / `AudioContext` level meter) — headless Linux environment without audio device testing.
- **Real `whisper.cpp` accuracy on a real sermon** — neither `whisper` / `whisper-cli` binary nor ggml model weights are installed or downloadable in this environment. No accuracy numbers are claimed.
- **Live Google Cloud Speech-to-Text API call** — no live service account credentials configured in test environment; tested with mocked `aiClient` and `fetchImpl` only.
- **Visual Electron screenshot inspection of popup / Settings > Listen** — not run in this environment.

## NOT built
- Auto-live / auto-preview mode (explicitly excluded by design — operator confirmation is mandatory).
- Lyric follow / song line tracking from mic audio.
- Automatic mic audio streaming encoder (PCM/WAV framing loop from renderer `MediaRecorder` / `AudioWorklet` into `listen:audioChunk`) beyond the IPC endpoint and Settings mic test meter; requires real audio device testing to tune chunk size/VAD.

## Commits
- `ff86a6c` `feat(listen): add detector, popup state machine, STT engines, and IPC`
- `5951429` `feat(ui): add Listen toggle, confirmation popup, and Settings > Listen`
- (final commit) `test(listen): fix range normalization, add listen tests and REPORT15`

RESULT: DONE
