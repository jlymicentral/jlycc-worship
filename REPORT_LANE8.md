# Lane 8 Report — Presenter Share Link

Branch: `lane8` (worktree `/home/rad-ubuntu/Projects/J-JLYCC/my-worship-fs-lane8`, base `56434d7`)

## Changes
- `src/electron/presenter/presenterShare.ts` (new): pure zero-dep TypeScript module ported from `jlycc-worship-remote/src/core/presenter-share.js`. Generates 128-bit URL-safe tokens, stores only SHA-256 hashes, verifies via `crypto.timingSafeEqual`, clamps expiry to max 96h, escapes HTML and inline script JSON, builds strict CSP + security headers, builds Tailscale Funnel commands scoped to the presenter port only, provides bad-token rate limiter, and renders the offline dark large-text preacher HTML page (zero external requests).
- `src/electron/presenter/presenterServer.ts` (new): isolated localhost (`127.0.0.1:8785`, **default OFF**) HTTP server. Serves only `/health`, `/p/:token`, and `/p/:token/state`; returns `403` for all other paths, `404` for invalid tokens, `410` for expired/revoked tokens, and `429` after repeated bad-token attempts.
- `src/types/IPC/Main.ts` & `src/electron/IPC/responsesMain.ts`: added `PRESENTER_STATUS`, `PRESENTER_START`, `PRESENTER_STOP`, `PRESENTER_CREATE_LINK`, `PRESENTER_REVOKE_LINK`, and `PRESENTER_UPDATE_LIVE` IPC handlers wired to lazy singleton `getPresenterServer()`.
- `src/frontend/components/settings/tabs/ShareSettings.svelte` (new): Settings > Share panel with Start/Stop server toggle, link generator (label + 1–96h expiry), one-time link display + copy button + offline QR code (`qrcode-generator`), active links list with Revoke, optional Tailscale Funnel command builder (`tailscale funnel --bg 8785`, `--bg off`, `status`), and automatic push of live slide/next slide/full item text from FreeShow `$outputs` store.
- `src/frontend/components/settings/Settings.svelte`: mounted `ShareSettings` inside the existing `activeRail === "share"` panel (no FreeShow/EasyWorship branding).
- `tests/presenter-share.test.mjs` (new): unit + real HTTP integration tests covering token hashing/timingSafeEqual, 96h expiry clamp & revoke, XSS escaping (`escapeHtml`, `escapeJsonForScript`, `renderPresenterHtml`), Tailscale Funnel port scoping, CSP/security headers, 403 route isolation, 410 revoke, and 429 bad-token lockout.

## TESTED
- `npm run build`: **exit 0** (frontend, servers, electron prod tsc, postbuild).
- `node --test tests/*.test.mjs`: **11/11 pass** (6 existing + 5 new `presenter-share` tests).
- Real Electron run under `xvfb-run`:
  - Remote `:5510` returned **HTTP 200**.
  - Clicked `Share` rail item, `Start Server`, `Generate Link` — one-time URL generated and QR `<img>` rendered.
  - Fetched live link: **HTTP 200**, `X-Frame-Options: DENY`, `Content-Security-Policy: default-src 'none'; script-src 'nonce-...'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; font-src 'none'; media-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`.
  - Navigated renderer to live presenter URL with sample John 3:16 slide pushed via `PRESENTER_UPDATE_LIVE`: **0 page errors, 0 failed requests**.
- Screenshots saved:
  - `/home/rad-ubuntu/Projects/J-JLYCC/worship-reference/fs-lane8-settings-share.png`
  - `/home/rad-ubuntu/Projects/J-JLYCC/worship-reference/fs-lane8-presenter-page.png`

## NOT TESTED
- Live preacher page opened from a separate mobile device over Tailscale Funnel (no real Funnel command was executed).
- Persisting active hashed share records across full app restart (current implementation holds active shares in memory while the app is running).
- Using Playwright's standalone headless Chromium binary (used Electron's CDP renderer directly because standalone Chromium cache was not installed in this profile).

RESULT: DONE
