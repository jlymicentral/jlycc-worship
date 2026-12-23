# REPORT_FS1 — My Worship (FreeShow GPL-3.0) Rebrand

- **Repo**: `/home/rad-ubuntu/Projects/J-JLYCC/my-worship-fs`
- **Branch**: `feat/my-worship` (baseline `7836697`, not pushed, `.build-briefs/` not staged)
- **Version**: `0.5.0`
- **License**: `LICENSE` (GPL-3.0) untouched. Legal credit line present in `README.md` and `src/frontend/components/main/popups/About.svelte`:
  `Based on FreeShow (GPL-3.0), https://github.com/ChurchApps/FreeShow`

## Commits

1. `46cd1f5` — `chore(rebrand): replace FreeShow icons with MW placeholder`
2. `e5dc426` — `chore(rebrand): update package metadata and electron-builder config`
3. `037ed43` — `fix(offline): disable auto-update, Sentry, and analytics phone-home`
4. `1cb06bd` — `chore(rebrand): replace user-visible FreeShow strings, logos, and URLs`
5. `6e64f5a` — `fix(build): remove unused fs import after disabling Sentry`

## What Changed

1. **Icons / Logos**: Generated clean dark-theme `"MW"` placeholder assets via `scripts/generateIcons.py` (`public/icon.png`, `public/512x512.png`, `public/icon.ico`, `public/icon.icns`, `public/dmg.png`, `public/import-logos/myworship.webp`). Deleted `public/import-logos/freeshow.webp`.
2. **Metadata & Installer Config**:
   - `package.json`: `name: "my-worship"`, `version: "0.5.0"`, `author: "JLYCC"`, `license: "GPL-3.0"`. Removed ChurchApps `repository` URL.
   - `config/building/electron-builder.yaml`: `appId: com.jlycc.myworship`, `productName: My Worship`, `artifactName: My-Worship-${version}-${os}-${arch}.${ext}`, `win.artifactName: My-Worship-${version}-win-${arch}.${ext}` (produces `My-Worship-0.5.0-win-x64.exe`). Removed ChurchApps `azureSignOptions`.
   - `public/index.html`, `public/loading.html`: Titles/headings set to `My Worship`.
   - Data folder changed to `Documents/My Worship` (`src/electron/utils/files.ts`, `src/electron/data/store.ts`). File extension `.show` kept for compatibility.
3. **Offline-First Phone-Home Disabled**:
   - `src/electron/utils/updater.ts`: `checkForUpdates()` disabled (no-op).
   - `src/frontend/utils/checkForUpdates.ts`: GitHub releases `fetch` disabled (`hasUpdate: false`).
   - `src/electron/IPC/responsesMain.ts`: Sentry SDK import and `Sentry.init(...)` removed; `autoErrorReport()` is a no-op.
   - `src/frontend/utils/analytics.ts`: Google Analytics Measurement Protocol tracking disabled (no-op).
4. **User-Visible Strings, Translations, URLs**:
   - Replaced `"FreeShow"` -> `"My Worship"` in 32 translation values across 29 `public/lang/*.json` files (keys preserved).
   - Replaced user-visible `FreeShow` text and `freeshow.webp` references across 31 source files (`Top.svelte`, `Splash.svelte`, `ProfileSelector.svelte`, `Tipbar.svelte`, `About.svelte`, `Import.svelte`, `ImportScripture.svelte`, `Outputs.svelte`, `Screens.svelte`, `recorder.ts`, `output.ts`, `chat.ts`, `cloudSync.ts`, `createData.ts`, `bible.ts`, `NdiSender.ts`, `OmtSender.ts`, `IcecastSender.ts`, `WebRtcHost.ts`, `backup.ts`, `StreamReceiverHost.ts`, `NemotronTranscriber.ts`, `stage/App.svelte`, `remote/components/Auth.svelte`, `menuTemplate.ts`, `quicksearch.ts`).
   - Removed/neutralized user-facing `freeshow.app` and `ChurchApps/FreeShow` doc, download, donate, issue, and Transifex links. Removed 27 external help links from `src/frontend/components/quicksearch/quicksearch.ts`.

## Remaining `freeshow` / `easyworship` References (Audit)

Excluding `.git`, `node_modules`, `build`, `public/build`, `.build-briefs`, `package-lock.json`, and `LICENSE`, 245 case-insensitive `freeshow` matches remain in internal/upstream-compatibility/credit locations:
- **Legal credit (required)**: `README.md`, `src/frontend/components/main/popups/About.svelte`.
- **Internal compatibility IDs / protocols / Bonjour / OSC / import types**: `freeshow_project`, `freeshow_template`, `freeshow_overlay`, `freeshow_action`, `freeshow_stage`, `freeshow_theme`, `freeshow-protected://`, `freeshow-cache`, `FREESHOW_VAAPI_DEVICE`, Bonjour `_freeshow._udp` (`src/electron/data/bonjour.ts`), OSC `/freeshow/*` (`src/electron/utils/api.ts`), `bibleDetecter.ts`, `Import.svelte` internal `id` fields.
- **Upstream comments / tests / CI templates / third-party integrations**: `// ----- FreeShow -----` file headers, upstream GitHub issue/PR URLs in code comments, `churchApps/*`, `canva/CanvaConnect.ts`, `onStage/OnStageProvider.ts`, `scripts/snap/*`, `.github/*`, `config/testing/*`, `S3Client.test.ts`, `zip.test.ts`.
- **Minor web server manifests/titles not yet renamed**: `src/server/{stage,remote,controller,output_stream,cam}/manifest.json` and `index.html`, plus 8 lowercase key hits in `public/lang/{ar,cs_CZ,ja,lt,sk,sr,ua,zh_TW}.json`.
- **`EasyWorship` hits**: Only in the built-in legacy `.db` song-database importer (`src/frontend/converters/easyworship.ts`, `src/frontend/components/main/popups/Import.svelte`, `src/electron/data/import.ts`, and `no_songswords_easyworship` lang toast keys). Not used as app branding.

## Build & Runtime Verification

- `npm ci` / `npm install`: Exit **1** — all JS packages installed; `postinstall` (`electron-builder install-app-deps`) succeeded for `@discordjs/opus`, `better-sqlite3`, `grandiose`, `libltc-wrapper`, `macadam`, and failed only on `node-hid` native rebuild (host missing `libusb-1.0-0-dev`).
- `node node_modules/electron/install.js`: Exit **0** — downloaded Electron binary (`225M`).
- `npm run build`: Exit **0** — `build:frontend:prod` (vite), `build:servers:prod` (controller, output_stream, stage, remote), `build:electron:prod` (tsc), and `postbuild` (minify + copy) all passed.
- Headless launch & screenshot:
  - Note: `xvfb-run` hung in this environment (stale X lock / xauth). Launched directly against `/usr/bin/Xvfb :123 -screen 0 1280x800x24 -nolisten tcp` with `NODE_ENV=production ./node_modules/electron/dist/electron --no-sandbox --disable-gpu .`.
  - App logged `Starting My Worship...`, `REMOTE on: 5510`, `STAGE on: 5511`, rendered dark-theme window.
  - Screenshot saved: `/home/rad-ubuntu/Projects/J-JLYCC/worship-reference/fs-main.png` (`139K`). Visually verified: shows **My Worship** title, **Welcome to My Worship** modal, **Documents/My Worship** data location, dark UI, no FreeShow text/logo.

## TESTED vs NOT TESTED

- **TESTED**:
  - Icon generation (`scripts/generateIcons.py`)
  - Production build (`npm run build`, exit 0)
  - Headless Electron startup on `Xvfb :123` + visual inspection of `fs-main.png`
  - Grep audit of remaining `freeshow` / `easyworship` references
- **NOT TESTED**:
  - Windows NSIS installer packaging (`My-Worship-0.5.0-win-x64.exe` — config only, intended for GitHub Actions)
  - `node-hid` native rebuild (requires `libusb-1.0-0-dev` on Linux host)
  - Full unit/playwright test suite (`npm test`)
  - About popup, Remote/Stage browser UI, NDI/OMT/Icecast/WebRTC runtime behavior
  - Live offline network capture to confirm zero outbound packets

RESULT: DONE
