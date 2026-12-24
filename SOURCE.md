# Obtaining & Building My Worship Source Code (GPL-3.0)

My Worship is free and open-source software licensed under the **GNU General Public License v3.0 (GPL-3.0)**.
Every installer and packaged build ships both `LICENSE` and `NOTICE` alongside the application.

## 1. Obtain the exact source code for any release

Each release is tagged in Git using the format `v<version>` (for example, `v0.5.2`).

```bash
git clone https://github.com/jlymicentral/jlycc-worship.git
cd jlycc-worship
git checkout v<version>
```

## 2. Build from source

Requirements: Node.js 22+ and npm. On Linux, install native build libraries first:

```bash
sudo apt-get update && sudo apt-get install -y libfontconfig1-dev uuid-dev libltc-dev libusb-1.0-0-dev libudev-dev
```

Install dependencies and build:

```bash
npm ci
npm run build
```

Package an installer locally (without publishing):

```bash
# Windows NSIS
npx electron-builder --config config/building/electron-builder.yaml --win --publish never

# Linux AppImage + deb
npx electron-builder --config config/building/electron-builder.yaml --linux AppImage deb --publish never
```

## 3. License & Upstream Attribution

- Full license text: [`LICENSE`](./LICENSE) (`https://github.com/jlymicentral/jlycc-worship/blob/main/LICENSE`)
- Upstream copyright & attribution: [`NOTICE`](./NOTICE)
