# REPORT8: Windows + Mac Installers (Unsigned, Draft Release)

## DESIGN FIRST
- Reuse map:
  - `package.json:12-65`: extended existing `"build"` block and scripts (`build:win`, `build:win:dir`).
  - `.github/workflows/build-win.yml` -> `git mv` to `.github/workflows/build-installers.yml`.
  - `build/icon.png`: verified 512x512 RGBA PNG (meets electron-builder >=512px PNG-to-ICNS requirement).
- Single source of truth: ONE `electron-builder` config in `package.json`; ONE workflow `.github/workflows/build-installers.yml`.
- Modules: `package.json` (packaging config + build scripts), `.github/workflows/build-installers.yml` (CI matrix build + draft release), `README.md` (user download/install docs).
- Extension point: future code signing/notarization plugs in via CI env vars only (`CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_*`) without restructuring workflow.
- NOT built: auto-update (`electron-updater`), code signing, notarization, Linux installers.
- `src/`: untouched.

## Deliverables & Commits (`feat/installers`, not pushed)
1. `963d59b` — `package.json`: added `build:mac` (`electron-builder --mac dmg --publish never`), `"mac"` target (`dmg`, `arm64` + `x64`, `icon: "build/icon.png"`, `identity: null`), unified `artifactName: "My-Worship-${version}-${os}-${arch}.${ext}"`. Kept `--publish never` on `build:win`.
2. `ceeda97` — `.github/workflows/build-installers.yml` (`git mv` from `build-win.yml`, history preserved): matrix `[windows-latest, macos-latest]`, Node 22, `npm ci` -> `npm test` -> platform build (`CSC_IDENTITY_AUTO_DISCOVERY: false`) -> `actions/upload-artifact@v4`. Final `release` job (`needs: build`, `if: startsWith(github.ref, 'refs/tags/v')`, `permissions: contents: write`) downloads all artifacts via `actions/download-artifact@v4` and runs `gh release create "$TAG" artifacts/* --draft --title "$TAG" --generate-notes` with `GH_TOKEN: ${{ github.token }}`. No third-party actions beyond `actions/*`.
3. `280bd14` — `README.md`: short plain-English guide covering app overview, Releases download naming, unsigned install steps (Windows SmartScreen "More info -> Run anyway"; macOS right-click Open / `xattr -cr "/Applications/My Worship.app"`), `arm64` vs `x64` guidance, and manual updates (no auto-update).
4. `REPORT8.md` (this file).

## Icon Check
- `build/icon.png`: `PNG image data, 512 x 512, 8-bit/color RGBA, non-interlaced` (`26500` bytes). >=512px, so electron-builder converts PNG -> ICNS automatically on macOS.

## TESTED
- Workflow YAML parse: `python3 -c "import yaml; ..."` -> PASS (`YAML OK: ['build', 'release'] matrix: ['windows-latest', 'macos-latest']`).
- `package.json` build config check: `node -e "..."` -> PASS (`artifactName: "My-Worship-${version}-${os}-${arch}.${ext}"`, `win` nsis x64, `mac` dmg arm64+x64 `identity: null`, `build:win` and `build:mac` include `--publish never`).
- `npm test` (`node --test tests/*.test.js` on Node v24.21.0, Linux): `34` total, `32` pass, `2` fail, `0` skipped, `0` cancelled.
  - Failure 1 (env): `tests/ai-setup.test.js:114` — `Hermes YAML snippet parses cleanly` (`Error: spawnSync ruby ENOENT`, `ruby` not installed on this Linux host).
  - Failure 2 (env): `tests/ws-server.test.js:1` — `Error: Cannot find module 'ws'` (`node_modules` not installed in this worktree).
  - No tests skipped or deleted.

## NOT TESTED
- `npm run build:mac` (`electron-builder --mac dmg --publish never`): cannot build macOS DMG on Linux.
- `npm run build:win` (`electron-builder --win nsis --publish never`): not run locally; handled by GitHub Actions `windows-latest`.
- GitHub Actions `build-installers.yml` execution on `windows-latest` / `macos-latest` and `gh release create --draft` on `v*` tag (not pushed).
- `tests/ws-server.test.js` runtime assertions (needs `npm ci` to install `ws`).
- `Hermes YAML snippet parses cleanly` in `tests/ai-setup.test.js` (needs `ruby` in environment).

RESULT: DONE
