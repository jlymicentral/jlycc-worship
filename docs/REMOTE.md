# Phone Remote over Tailscale

Control **My Worship** from an Android phone using **Tailscale** (WireGuard-encrypted private network). No port forwarding, no public internet exposure, no router setup needed.

## Quick Setup

1. Install Tailscale on this PC and on the Android phone, log in with the **SAME** account.
2. Open **Remote** in My Worship, set a pairing code (min 6 digits), and turn Remote **ON**.
3. On the phone:
   - **Option A (Android APK):** Download `my-worship-remote-<version>.apk` from the GitHub **Releases** page (draft release from `remote-v*` tags) and install it. If Android asks, allow **Install unknown apps**.
   - **Option B (Browser):** Open `http://<tailscale-ip>:<port>/` (shown live in the Remote dialog) in Chrome on the phone.
4. Enter this PC's Tailscale IP and the pairing code.
5. Tap **Go Live**.

## Security Model

- When Remote is ON, the server binds **only** to the PC's Tailscale interface (`100.64.0.0/10`) if detected.
- If Tailscale is **not** detected, the server binds to `127.0.0.1` and shows:
  `Tailscale not detected - remote reachable from this PC only`.
- An explicit opt-in toggle **Allow LAN (less secure)** is available (OFF by default).
- Every client must authenticate with the pairing code (`safeEqual` comparison, per-IP throttling, global lockout).
- Cross-origin browser WebSocket requests are rejected; only native clients (no `Origin`), allowlisted origins, and the same-origin built-in phone page are allowed.
- **Why cleartext (`http://` / `ws://`) is allowed in the Android APK:** traffic is already end-to-end encrypted by Tailscale's WireGuard tunnel (`100.64.0.0/10`). See `android/app/src/main/res/xml/network_security_config.xml`.

## Controls Available

- `goLive` (with optional `itemIndex`, `slideIndex` when tapping the schedule list)
- `prev`, `next` (slides)
- `prevItem`, `nextItem` (schedule items)
- `logo`, `black`, `clear`
- `getState` / live state push (`Slide N of M` + current slide text + schedule list)

Not built yet: remote Alerts and Clock/Countdown controls.

## Troubleshooting

- **Cannot connect:** Is Tailscale ON on both the PC and the Android phone?
- **Still unreachable:** Are both devices logged into the **same** Tailscale account?
- **PC firewall prompt:** Allow My Worship on private/Tailscale networks.
- **Pairing locked:** Click **Re-enable Pairing & Rotate Code** in My Worship's Remote dialog, then enter the new code on the phone.
- **APK install blocked:** Enable **Install unknown apps** for Chrome / Files when sideloading.

## Building the APK

Push a tag matching `remote-v*` (or run the **Build Android Remote APK** workflow manually in GitHub Actions). The workflow builds a debug-signed sideload APK (`assembleDebug`) on `ubuntu-latest` with Java 17 and Gradle 8.7, uploads `my-worship-remote-<version>.apk`, and attaches it to a draft GitHub release on tag pushes.
