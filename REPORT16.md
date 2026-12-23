# REPORT16: Presenter Share Link

## DESIGN
- **Core module (`src/core/presenter-share.js`)**: Pure helpers for 128-bit URL-safe random tokens (`crypto.randomBytes(16).toString('base64url')`), SHA-256 hashing and constant-time comparison (`crypto.timingSafeEqual`), 96-hour (4-day) hard expiry cap starting at click time (`created_at`), single extend capped at 96h, remaining-time formatting (`expires in 3d 4h`), scope matching (collections and schedule items), state machine (`preview` -> `unlocked` -> `locked`, plus `expired`), action validation (only `next`, `prev`, `jump` within active scoped item), HTML escaping, per-IP bad-token rate limiter with lockout, per-token action rate limiter, and Tailscale Funnel command builder/status parser.
- **Persistence (`src/db/store.js`)**: Added `presenter_shares` SQLite table storing `token_hash` (SHA-256 hex, `UNIQUE`) only — raw tokens are never stored or logged. Supports create, list, get, find-by-token, update, revoke, extend (max once, capped at 96h), and `expireStalePresenterShares(nowMs)` on startup and hourly timer. Collections, slides, and library are never touched or deleted when a link expires.
- **Dedicated listener (`src/main/presenter-server.js`)**: Separate HTTP + WebSocket server on its own port (default `8785`, bound using existing remote bind rules). Strictly serves only `/p/<token>` (`page`, `/state`, `/action`, `/request`, `/ws`) and `/health`. All operator/API/MCP routes return `403`. Expired/revoked links return HTTP `410` with `"This link has expired, ask the operator for a new one"`. Security headers (`Content-Security-Policy` with nonce, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`). Dynamic text HTML-escaped and JSON-escaped for script injection safety.
- **Operator API, MCP & IPC (`src/main/commands.js`, `src/main/api-server.js`, `src/mcp/server.js`, `src/main/main.js`, `src/main/preload.js`)**:
  - Commands: `createShare`, `listShares`, `revokeShare`, `handoverShare`, `extendShare`. `tokenHash` is stripped from all operator list/create responses.
  - REST API: `GET /shares`, `POST /shares`, `DELETE /shares/{id}`, `POST /shares/{id}/handover`.
  - MCP tools: `create_share`, `list_shares`, `revoke_share`, `handover_share`.
  - Main lifecycle: auto-starts presenter server on first share click, expires stale links on startup and hourly, emits non-blocking post-presentation prompt (`event:sharePrompt`) when the live item leaves a shared link's scope, and detects/runs Tailscale Funnel only on explicit operator click scoped to the presenter port (`tailscale funnel --bg <port>`).
- **Desktop UI (`src/renderer/app.js`, `src/renderer/styles.css`)**:
  - `Settings > Share` tab with multi-select Collections & Schedule items, label input, "Presenter must request" switch, Share button, link + offline QR (`window.QrCode.renderQrSvg`) + Copy, active links list (label, scope, state, remaining time, last seen, activity line, Hand over / Take back, Extend once, Revoke now), and Tailscale Funnel status/commands/buttons with LAN/hotspot warning.
  - `Share` button on schedule item rows and user collection tree items.
  - Non-blocking post-presentation banner (`[Expire now] [Keep active] [Ask me later]`), operator request popup (`[Approve] [Deny]`), and `ESC` key to take back handed-over control.

## TESTED vs NOT TESTED
### TESTED
- `node --test tests/presenter.test.js` — **9/9 PASS**:
  - Token generation (128-bit URL-safe), SHA-256 hashing, constant-time compare.
  - XSS escaping helper (`<script>`, quotes, `&`).
  - Expiry with fake clock: click-start, 96h hard cap, extend max once capped at 96h, raw token absent from SQLite, expire on restart.
  - Persistence round trip across DB close/reopen (hashed only).
  - State machine: `preview` -> `unlocked` -> `locked`, handover/take back, `requireRequest`, rejection of operator commands (`black`, `logo`, `clear`) and out-of-scope item/slide jumps (`403`).
  - Real HTTP presenter server (`127.0.0.1` ephemeral port): listener separation (`403` on `/state`, `/songs`, `/settings`, `/openapi.json`, `/live/black`, `/shares`), CSP + security headers, XSS-escaped HTML, scoped preview, live unlock, `next` slide, `403` on operator commands & out-of-scope jump, lock on leaving scope, `410` page on revoke, and `429` lockout after repeated bad tokens.
  - Operator REST API (`GET/POST /shares`, `DELETE /shares/{id}`, `POST /shares/{id}/handover`) and MCP tool definitions (`create_share`, `list_shares`, `revoke_share`, `handover_share`).
  - Tailscale Funnel command builder (scoped to presenter port only) and status URL parser.
  - Collection scope matching.
- Full suite `npm test` — **106/107 PASS** (1 pre-existing failure unrelated to presenter: `tests/ai-setup.test.js:114`, `spawnSync ruby ENOENT` because `ruby` is not installed on this host).

### NOT TESTED
- Real Tailscale Funnel (`tailscale funnel --bg <port>`) against a public `*.ts.net` URL (not run/claimed).
- Real phone browser over LAN/hotspot or Funnel.
- End-to-end Electron GUI click-through of `Settings > Share` modal, QR scan, and post-presentation banner.

## NOT built
- Presenter file uploads.
- Presenter slide editing.
- Presenter accounts/login.
- Web Push notifications.

RESULT: DONE
