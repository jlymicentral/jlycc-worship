# REPORT10: macOS DMG dual-arch build (arm64 + x64)

## Root cause
`package.json` `build.mac.target` already listed `arm64` and `x64`, but `scripts.build:mac` ran `electron-builder --mac dmg --publish never`. Passing `--mac dmg` without arch flags causes electron-builder to build only the host arch (`arm64` on `macos-latest`).

## Changes
- `package.json`: updated `scripts.build:mac` to `electron-builder --mac dmg --arm64 --x64 --publish never`.
- `tests/build-config.test.js`: added assertions that `scripts.build:mac` includes `--mac dmg`, `--arm64`, and `--x64`, and that `build.artifactName` includes `${os}` and `${arch}` with `build.mac.target` dmg arch `['arm64', 'x64']`.

## Verified unchanged
- `package.json` `build.artifactName`: `My-Worship-${version}-${os}-${arch}.${ext}` produces distinct `My-Worship-1.0.0-mac-arm64.dmg` and `My-Worship-1.0.0-mac-x64.dmg`.
- `.github/workflows/build-installers.yml`: macOS job uploads `dist/*.dmg` and `dist/*.blockmap`; release job downloads with `merge-multiple: true` and runs `gh release create "$TAG" artifacts/*`, so both DMGs are included.
- `README.md`: already lists both **macOS (Apple Silicon)** (`mac-arm64.dmg`) and **macOS (Intel)** (`mac-x64.dmg`).

## Verification
- `npm ci && npm test`: 50 tests, 49 pass, 1 known fail (`tests/ai-setup.test.js:114` `spawnSync ruby ENOENT`).
- Not tested: actual `npm run build:mac` DMG output (requires macOS runner).

RESULT: DONE
