# Phone Remote over Tailscale or Offline (Hotspot / Bluetooth Tethering)

Control **My Worship** from an Android phone using **Tailscale** (WireGuard-encrypted private network) or **offline** with no internet and no Tailscale via a phone hotspot or Android Bluetooth tethering.

## Quick Setup (Tailscale)

1. Install Tailscale on this PC and on the Android phone, log in with the **SAME** account.
2. Open **Remote** in My Worship, set a pairing code (min 6 digits), and turn Remote **ON**.
3. On the phone: scan the QR code, **or** install `my-worship-remote-<version>.apk` from GitHub **Releases**, **or** open `http://<tailscale-ip>:<port>/` in Chrome.
4. Tap **Go Live**.

## Quick Setup (No Wi-Fi / Offline)

No Wi-Fi? Turn on the phone hotspot (or **Settings > Hotspot & tethering > Bluetooth tethering**), connect this PC to it, turn on **Allow local network (hotspot / Bluetooth tethering)** in Remote settings, then scan the QR code.

- If multiple private network interfaces exist (e.g., Wi-Fi + Bluetooth tethering), pick the right one in the **Local network interface** dropdown and click **Save & Restart**.
- If the hotspot assigns a new IP later, re-scan the QR code (or copy the updated link).

## Security Model

Address priority (binds to **one** address only, never `0.0.0.0`):
1. **Tailscale** (`100.64.0.0/10`) if present.
2. **Offline (hotspot/Bluetooth)** — chosen private RFC1918 IPv4 (`10/8`, `172.16/12`, `192.168/16`) only when **Allow local network** is enabled (OFF by default). Public IPs and `0.0.0.0` are rejected.
3. **Localhost only** (`127.0.0.1`) with a warning if neither is available.

All modes keep:
- Pairing code authentication (`safeEqual` comparison), per-IP throttling, and global lockout.
- Origin allow-list (rejects foreign browser origins; allows native clients and the same-origin phone page).
- **Why cleartext (`http://` / `ws://`) is allowed in the Android APK:** Tailscale encrypts traffic via WireGuard; offline mode runs directly over your private phone hotspot or Bluetooth tether. See `android/app/src/main/res/xml/network_security_config.xml`.

## Controls Available

- `goLive` (with optional `itemIndex`, `slideIndex` when tapping the schedule list)
- `prev`, `next` (slides)
- `prevItem`, `nextItem` (schedule items)
- `logo`, `black`, `clear`
- `getState` / live state push (`Slide N of M` + current slide text + schedule list)

Not built yet: remote Alerts and Clock/Countdown controls.

## Troubleshooting

- **Cannot connect (Tailscale):** Is Tailscale ON on both the PC and the Android phone? Same account?
- **Cannot connect (hotspot/Bluetooth):** Is the hotspot/tethering ON and is this PC connected to the **same** network?
- **AP isolation:** Some hotspots/routers isolate clients from each other. Disable AP/client isolation if present.
- **Wrong interface:** If the PC has multiple private interfaces, select the hotspot/tethering interface in Remote settings.
- **PC firewall prompt:** Allow My Worship on private/tethered networks.
- **Hotspot changed IP:** Re-scan the QR code in Remote settings after reconnecting.
- **Pairing locked:** Click **Re-enable Pairing & Rotate Code** in My Worship's Remote dialog, then enter the new code on the phone.
- **APK install blocked:** Enable **Install unknown apps** for Chrome / Files when sideloading.

## Building the APK

Push a tag matching `remote-v*` (or run the **Build Android Remote APK** workflow manually in GitHub Actions). The workflow builds a debug-signed sideload APK (`assembleDebug`) on `ubuntu-latest` with Java 17 and Gradle 8.7, uploads `my-worship-remote-<version>.apk`, and attaches it to a draft GitHub release on tag pushes.
