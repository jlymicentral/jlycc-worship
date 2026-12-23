# My Worship

My Worship is a clean-room church worship presentation desktop app built for JLYCC with Electron and vanilla HTML/JS/CSS. It provides a 3-panel schedule/preview/live workflow for songs, scriptures (KJV and Ang Dating Biblia 1905), media, presentations, themes, alerts, countdowns, MIDI, and local remote control via WebSocket/REST/MCP.

## Download

Get the latest installers from the repository's **Releases** page on GitHub.

Files follow the naming pattern `My-Worship-<version>-<os>-<arch>.<ext>`:

- **Windows (x64):** `My-Worship-<version>-win-x64.exe`
- **macOS (Apple Silicon):** `My-Worship-<version>-mac-arm64.dmg`
- **macOS (Intel):** `My-Worship-<version>-mac-x64.dmg`

## Installing (Unsigned Builds)

Installers are currently **unsigned** (no paid code-signing certificate or Apple notarization), so your OS will show a warning on first launch.

### Windows

1. Run `My-Worship-<version>-win-x64.exe` to install.
2. If Windows SmartScreen appears, click **More info** -> **Run anyway**.

### macOS

1. Open the `.dmg` matching your Mac and drag **My Worship** into **Applications**.
   - **Apple Silicon (`arm64`):** Macs with M1, M2, M3, M4, or newer chips.
   - **Intel (`x64`):** Older Macs with Intel processors.
   - If unsure, click the Apple menu -> **About This Mac**. Look for **Chip** (`arm64`) or **Processor** (`x64`).
2. To open the unsigned app for the first time, either:
   - Right-click (or Control-click) **My Worship.app** in Applications -> **Open** -> **Open**, **or**
   - Run this command in Terminal:
     ```bash
     xattr -cr "/Applications/My Worship.app"
     ```

## Phone remote

Control My Worship from an Android phone over **Tailscale** (WireGuard-encrypted tailnet, no port forwarding) or **offline** via phone hotspot / Bluetooth tethering (no internet needed).

1. **Tailscale:** Install Tailscale on this PC and on the Android phone, log in with the SAME account.
2. **No Wi-Fi?** Turn on the phone hotspot (or *Settings > Hotspot & tethering > Bluetooth tethering*), connect this PC to it, and turn on **Allow local network (hotspot / Bluetooth tethering)** in Remote settings.
3. Open **Remote** in My Worship and turn Remote **ON**.
4. Scan the QR code with your phone camera (or install `my-worship-remote-<version>.apk` from **Releases** / open `http://<ip>:<port>/` in Chrome and enter the pairing code).
5. Tap **Go Live**.

For sideloading the APK, enable **Install unknown apps** when Android prompts you. See [docs/REMOTE.md](docs/REMOTE.md) for troubleshooting and security details.

## Updates

There is **no auto-update** in this release. To update, download the newest installer from the **Releases** page and install it manually.
