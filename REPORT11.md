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

## QR Pairing (added on top of REPORT11)
- **Shared link builder & parser**: `src/core/remote-link.js` (`RemoteLink.buildPairingLink`, `RemoteLink.parsePairingLink`) — single UMD module used by:
  - PC renderer (`src/renderer/index.html` + `src/renderer/app.js`).
  - Phone web page (`src/remote/index.html`, injected inline by `src/main/ws-server.js` `loadRemoteHtml()` so still 1 HTTP request and zero duplication).
  - Android APK setup screen (`android/app/build.gradle` copies `../../src/core/remote-link.js` into generated assets `build/generated/assets/remoteLink`; `MainActivity.java` adds optional "Paste pairing link" + "Fill" button and evaluates `RemoteLink.parsePairingLink(...)` inside the WebView).
- **Offline QR encoder**: `src/renderer/qr.js` (`QrCode.encodeQr`, `QrCode.renderQrSvg`) — zero dependencies, no CDN, ISO/IEC 18004 Byte mode, ECC Level M (Versions 1–10), renders crisp inline SVG.
- **Remote settings panel**: `src/renderer/app.js` (`buildPairingQrBlock`, `buildRemoteInstructionsHtml`, `openWsModal`):
  - Renders QR code + `"Copy Link"` button ONLY when Remote is ON (`running === true`) AND a Tailscale IP exists AND a pairing code is set.
  - Hides QR and displays warning text when Remote is OFF, in LAN mode, or localhost only.
  - Refreshes QR and Copy Link live on port/code input change; never logs the pairing code.
- **Phone page**: `src/remote/index.html` parses `#code=...` via `RemoteLink.parsePairingLink(location.hash)`, stores in `localStorage`, strips hash via `history.replaceState`, and auto-connects. Hash is never sent to the server.
- **Bug fixed during verification**: `src/renderer/qr.js` `writeFormatInfo` bottom-left vertical strip order corrected so bits 14..8 map to `(size-1, 8)..(size-7, 8)`.

### QR TESTED vs NOT TESTED
- **TESTED**:
  - `npm test` — 65 tests, **64 passed**, **1 failed** (known env issue: `tests/ai-setup.test.js:114` `spawnSync ruby ENOENT`).
  - All 10 tests in `tests/android-remote.test.js` passed, including:
    - `RemoteLink` build/parse round trips, URL-encoding, hash-only, default port, invalid inputs.
    - QR deterministic matrix output + real OpenCV `cv2.QRCodeDetector` decode check on `HELLO WORLD`, `http://100.85.12.34:8780/#code=654321`, and URL-encoded `http://100.120.45.67:9123/#code=a%20b%26c%3D1`.
    - Phone page VM test: reads `#code` from hash, saves to `localStorage`, strips hash via `history.replaceState`, auto-connects and sends `{ cmd: 'auth', code }`.
    - Instructions panel renders `<svg>` QR + `Copy Link` ONLY when Remote ON + Tailscale IP; hides QR on OFF, LAN-opt-in, and localhost-only.
  - `node --check` on all `src/renderer/*.js` and `src/main/**/*.js` passed (via `tests/fix-round1.test.js`).
- **NOT TESTED**:
  - Real phone camera scan (no phone available on R9).
  - Android APK Gradle build (`assembleDebug` + `copySharedRemoteLink` task) — no Android SDK on R9.
  - Live Electron modal visual inspection of QR SVG and live input refresh.

## OFFLINE (Hotspot / Bluetooth Tethering)
- **Address selection (`src/main/ws-server.js`)**:
  - Added `isPrivateIpv4(ip)` for RFC1918 IPv4 only (`10/8`, `172.16/12`, `192.168/16`; rejects `0.0.0.0`, loopback, Tailscale CGNAT, and public IPs).
  - Updated `selectWsBindAddress()` with third mode `offline` (`Offline (hotspot/Bluetooth)`). Priority: Tailscale IP -> chosen private interface (when `wsAllowLan` / `allowLocal` is ON) -> `127.0.0.1` + warning. **Never** binds to `0.0.0.0`.
  - Pairing code (`safeEqual`), per-IP/global throttling, lockout, and origin allow-list unchanged.
- **Settings persistence (`src/core/defaults.js`, `src/main/commands.js`, `src/main/main.js`)**:
  - Kept `wsAllowLan: false` (default OFF) for `"Allow local network (hotspot / Bluetooth tethering)"`.
  - Added `wsPreferredInterface: ''` (sanitized in `commands.js`) so users can pick a specific interface when multiple private interfaces exist.
- **UI & Docs (`src/renderer/app.js`, `README.md`, `docs/REMOTE.md`)**:
  - Mode label shows `Tailscale` / `Offline (hotspot/Bluetooth)` / `Localhost only`.
  - Shows interface dropdown (`#m-ws-interface`) when multiple private interfaces are detected.
  - QR + Copy Link + Copy URL use the selected Tailscale or offline private IP.
  - Added offline setup instructions (`No Wi-Fi? Turn on the phone hotspot (or Settings > Hotspot & tethering > Bluetooth tethering)...`) and troubleshooting (AP isolation, wrong interface, firewall prompt, hotspot IP change -> re-scan QR).
- **Android APK (`android/app/src/main/java/org/jlycc/worshipremote/MainActivity.java`, `activity_main.xml`)**:
  - Added `isAllowedRemoteIp()` accepting Tailscale (`100.64-127.x.x`) and private IPv4 (`10.x`, `172.16-31.x`, `192.168.x`).
  - Added `WebViewClient.onReceivedError` handler returning to setup with `"Connection timed out. Is the hotspot on? Same network?"`.

### OFFLINE TESTED vs NOT TESTED
- **TESTED**:
  - `npm test` — 66 tests, **65 passed**, **1 failed** (known env issue: `tests/ai-setup.test.js:114` `spawnSync ruby ENOENT`).
  - All 11 tests in `tests/android-remote.test.js` passed:
    - `isPrivateIpv4` boundaries (RFC1918 vs public / `0.0.0.0` / loopback / Tailscale).
    - `selectWsBindAddress` matrix: Tailscale only, hotspot only, both (Tailscale wins), none, multiple private interfaces + `preferredInterface`, public IP + `0.0.0.0` rejected, toggle off, bind never `0.0.0.0`.
    - `RemoteLink` build/parse round trip for `192.168.43.10`, `172.20.10.2`, `10.0.0.5`.
    - UI instructions panel renders `Offline (hotspot/Bluetooth)`, QR SVG for private IP, Bluetooth tethering instructions, and AP isolation troubleshooting.
  - `node --check` on all `src/renderer/*.js` and `src/main/**/*.js` passed (via `tests/fix-round1.test.js`).
- **NOT TESTED**:
  - Real phone hotspot / Android Bluetooth tethering connection (no phone/tethered device on R9).
  - Android APK Gradle build (`assembleDebug`) — no Android SDK on R9.
  - Live Electron modal visual inspection of interface dropdown and QR in offline mode.

RESULT: DONE
