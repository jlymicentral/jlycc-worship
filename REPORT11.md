# REPORT11: Android Remote over Tailscale

## DESIGN (Reuse Map & Architecture)
- **WS Server & Pairing**: `src/main/ws-server.js` (`createWsControlServer`) — reused pairing code (`safeEqual`), per-IP/global throttling, lockout, origin allow-list, state broadcast. Wrapped in Node `http.createServer` on same host/port to serve phone web page on `GET /`.
- **Command Name Source of Truth**: `src/core/validate.js` (`ALLOWED_WS_COMMANDS`) — single source of truth. Added `'goLive'` (with optional non-negative integer `itemIndex`/`slideIndex` validation) so remote can trigger Go Live and tap schedule items.
- **State Machine**: `src/main/state.js` (`handleCommand`) — added `case 'goLive'`. Reused `commands.liveCommand` / `commands.goLive` (`src/main/commands.js`).
- **Settings & Persistence**: `src/core/defaults.js` (`DEFAULT_SETTINGS`) — added `wsAllowLan: false`. Reused `commands.updateSettings` (`src/main/commands.js`) with `allowSensitive: true`.
- **Main IPC & Lifecycle**: `src/main/main.js` (`getWsInfo`, `startWsServer`, `ws:restart`, `ws:reenablePairing`). Exported `selectWsBindAddress` and `isTailscaleIp` from `src/main/ws-server.js` for Tailscale `100.64.0.0/10` binding.
- **Remote Settings Modal**: `src/renderer/app.js` (`buildRemoteInstructionsHtml`, `openWsModal`) — added "How to connect your phone" panel, live IP/port/code/URL copy buttons, connected phone count, Tailscale warning, and "Allow LAN (less secure)" toggle.
- **Android APK**: Plain Android WebView Gradle project in `android/` (smallest option, zero new npm/Capacitor deps) + `.github/workflows/build-android.yml` (`assembleDebug`, draft release on `remote-v*` tags).
- **API Server**: `src/main/api-server.js` — unchanged (REST API stays separate).
- **NOT built**: Remote Alerts/Clock controls (no WS commands exist for them in `ALLOWED_WS_COMMANDS`); Play Store/release keystore signing; QR code pairing; TLS/wss (Tailscale provides WireGuard encryption).

## What Changed
1. `0d747cc` — `src/core/defaults.js`, `src/core/validate.js`, `src/main/state.js`, `src/main/commands.js`, `src/main/ws-server.js`, `src/main/main.js`:
   - `isTailscaleIp()` / `selectWsBindAddress()`: binds ONLY to `100.64.0.0/10` when present; else `127.0.0.1` with warning `"Tailscale not detected - remote reachable from this PC only"`; opt-in `wsAllowLan: true` binds `0.0.0.0`.
   - `ws-server.js` wraps `WebSocketServer` in `http.createServer` serving `src/remote/index.html` on `GET /`, `GET /index.html`, `GET /remote`, and `GET /health` with `X-Content-Type-Options: nosniff` and `Cache-Control: no-store`.
   - Same-origin browser requests (`Origin: http://<host>`) allowed so the served phone page works while rejecting foreign origins (`403`).
   - Added `'goLive'` (optional `itemIndex`, `slideIndex`) to `ALLOWED_WS_COMMANDS`.
2. `aaaf9a4` — `src/remote/index.html`:
   - Mobile-first dark phone web remote, >=48px touch targets, no external CDN/fonts.
   - Pairing code stored in `localStorage` (also reads and strips `#code=...` hash from Android wrapper).
   - Buttons: Prev, Next, Go Live, Logo, Black, Clear, Item Prev, Item Next.
   - Live slide text + `"Slide N of M"` + schedule list (tap to select/go live) + connection status + auto-reconnect backoff.
3. `88b1182` — `android/` + `.github/workflows/build-android.yml`:
   - Minimal plain Android WebView Gradle project ("My Worship Remote").
   - First-run screen: "Laptop Tailscale IP", "Port" (8780), "Pairing code", "Connect", persisted in `SharedPreferences`.
   - `res/xml/network_security_config.xml`: cleartext permitted ONLY because traffic runs inside Tailscale's WireGuard tunnel (documented).
   - GitHub Actions workflow on `remote-v*` tags or `workflow_dispatch`: `ubuntu-latest`, Java 17, Gradle 8.7, `assembleDebug`, uploads `my-worship-remote-<version>.apk`, creates draft GitHub release on tags.
4. `e9eb936` — `src/renderer/app.js`, `README.md`, `docs/REMOTE.md`:
   - In-app "How to connect your phone" panel with live Tailscale IP (or `"Tailscale not detected - install it"`), port, pairing code + Copy, browser URL + Copy, Remote ON/OFF, connected phones count, warning banner, "Allow LAN (less secure)" checkbox, 5-step setup, and troubleshooting list.
   - README.md "Phone remote" section and `docs/REMOTE.md`.
5. Tests — `tests/android-remote.test.js`:
   - Tailscale/loopback/LAN address selection, phone page served + controls + no CDNs, WS round trip (wrong code rejected, pair, next, goLive, select item, same-origin), instructions panel live rendering, workflow & network_security_config checks.

## TESTED vs NOT TESTED
- **TESTED**:
  - `npm ci` — succeeded (0 errors).
  - `npm test` — 61 tests, **60 passed**, **1 failed** (known env issue: `tests/ai-setup.test.js:114` `spawnSync ruby ENOENT`).
  - All 6 tests in `tests/android-remote.test.js` passed.
  - All 6 tests in `tests/ws-server.test.js` passed.
  - `python3` `yaml.safe_load` check on `.github/workflows/build-android.yml` — `YAML OK: ['build-apk', 'release']`.
  - `tests/fix-round1.test.js` `node --check` on all `src/renderer/*.js` and `src/main/**/*.js` passed.
- **NOT TESTED**:
  - Android APK Gradle build (`assembleDebug`) — no Android SDK on R9.
  - Real Android phone sideloading, WebView runtime, and live Tailscale tunnel connection — no phone/Android device on R9.
  - GitHub Actions workflow execution — not pushed (per brief: DO NOT PUSH).

## NOT Built
- Remote Alerts and Clock/Countdown buttons (no corresponding commands exist in `ALLOWED_WS_COMMANDS`).
- Release keystore signing / Play Store publishing.
- QR code pairing.
- TLS/`wss://` (Tailscale WireGuard tunnel handles encryption).

RESULT: DONE
