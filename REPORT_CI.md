# REPORT_CI — Local CI Prep (Windows Release + Android Remote APK)

- **Repo**: `/home/rad-ubuntu/Projects/J-JLYCC/my-worship-fs`
- **Branch**: `feat/my-worship` (local only — NO repo created, NO push, NO publish, `.build-briefs/` untouched)

## DONE

1. **Windows-only Release Workflow (`.github/workflows/release.yml`)**:
   - Triggers: `push.tags: ['v*']` and `workflow_dispatch`.
   - Single `build-windows` job on `windows-2022`: `npm ci` -> `npm run build` -> `npx electron-builder --config config/building/electron-builder.yaml --win --publish never`.
   - Uploads `dist/*.exe` via `actions/upload-artifact@v4` (`My-Worship-Windows-x64`).
   - Attaches `dist/*.exe` to a draft GitHub Release via `softprops/action-gh-release@v2` on `v*` tags.
   - Removed Linux, ARM, and macOS release jobs.
2. **Removed Upstream / ChurchApps Workflows**:
   - Deleted `.github/workflows/winget.yml` (published to `ChurchApps.FreeShow`).
   - Deleted `.github/workflows/polinrider-scan.yml` (called `ChurchApps/.github/.github/workflows/polinrider-scan.yml@main`).
3. **Android Remote Workflow + Wrapper Project**:
   - Copied `jlycc-worship-remote/android/` (`100K`) into `./android-remote/`.
   - Added `.github/workflows/android.yml` (`workflow_dispatch` + `push.tags: ['remote-v*']`, `working-directory: android-remote`, builds debug APK, uploads artifact, attaches to draft GitHub Release via `softprops/action-gh-release@v2`).
4. **Installer Branding & No-Publish Lock (`config/building/electron-builder.yaml`)**:
   - `appId: com.jlycc.myworship`
   - `productName: My Worship`
   - `publish: null`
   - `win.artifactName: My-Worship-${version}-win-${arch}.${ext}` (`My-Worship-0.5.0-win-x64.exe`)
   - Icon: `build/public/icon.png` (generated `MW` icon).
   - Grep check across `.github/workflows/` and `config/building/electron-builder.yaml` for `freeshow|churchapps`: **0 hits**.

## Verification

- **YAML parse (`python3 yaml.safe_load`)**:
  - `.github/workflows/android.yml`: OK (`jobs: ['build-apk', 'release']`)
  - `.github/workflows/release.yml`: OK (`jobs: ['build-windows']`)
  - `.github/workflows/build.yml`, `ci.yml`, `playwright.yml`: OK
  - `config/building/electron-builder.yaml`: OK (`com.jlycc.myworship`, `My Worship`, `publish=None`)
- `node --test tests/*.test.mjs`: **31/31 pass**, 0 fail (`222ms`).
- `npm run build`: exit **0** (`genApiSpec.ts`: 171 actions, Vite frontend, 4 servers, Electron TS, `postbuild`).
- `npx electron-builder --config config/building/electron-builder.yaml --linux dir --publish never -c.npmRebuild=false`: **PASS** — packaged `dist/linux-unpacked/resources/mcp/` containing `my-worship-mcp.mjs` (`6.3K`) and `openapi.json` (`142K`). (With default `npmRebuild=true`, `node-hid` fails on this Linux host due to missing `libusb-1.0-0-dev`; `@discordjs/opus`, `better-sqlite3`, `grandiose`, `libltc-wrapper`, `macadam` all succeeded.)

## NOT DONE / NOT TESTED

- `actionlint` and `wine` are not installed on this Linux host, so YAML was validated with `python3 yaml.safe_load` and `--linux dir` was run instead of `--win --dir`.
- Actual Windows NSIS `.exe` build and Android Gradle APK build will run on GitHub Actions once a repo is created and pushed by Boss.
- No remote repository created, nothing pushed, nothing published.
- Legacy `.github/ISSUE_TEMPLATE/*` and `config/building/snapcraft.yaml` were left untouched (not part of Windows release or Android workflows).

RESULT: DONE
