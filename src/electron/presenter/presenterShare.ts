// Pure zero-dependency Presenter Share logic (ported from My Worship src/core/presenter-share.js).
// Raw tokens are NEVER stored or logged — only SHA-256 hashes are persisted.

import crypto from "node:crypto"

export const HARD_EXPIRY_HOURS = 96
export const HARD_EXPIRY_MS = HARD_EXPIRY_HOURS * 60 * 60 * 1000 // 4 days (96 hours)
export const DEFAULT_PRESENTER_HOST = "127.0.0.1"
export const DEFAULT_PRESENTER_PORT = 8785
export const MAX_LABEL_LEN = 120
export const MAX_SLIDE_TEXT_LEN = 8000

const DEFAULT_RATE_WINDOW_MS = 60_000
const DEFAULT_BAD_TOKEN_MAX = 10
const DEFAULT_LOCKOUT_MS = 5 * 60_000

export interface PresenterShareRecord {
    id: string
    label: string
    tokenHash: string
    createdAt: number
    expiresAt: number
    revokedAt: number | null
}

export interface PresenterLiveSnapshot {
    title: string
    currentSlide: string
    nextSlide: string
    itemText: string
    slideIndex: number
    totalSlides: number
    updatedAt: number
}

export interface PresenterPagePayload {
    label: string
    remainingText: string
    live: PresenterLiveSnapshot
}

export function emptyLiveSnapshot(): PresenterLiveSnapshot {
    return {
        title: "",
        currentSlide: "",
        nextSlide: "",
        itemText: "",
        slideIndex: -1,
        totalSlides: 0,
        updatedAt: Date.now()
    }
}

export function generatePresenterToken(): string {
    return crypto.randomBytes(16).toString("base64url")
}

export function hashPresenterToken(rawToken: string): string {
    return crypto.createHash("sha256").update(String(rawToken || "")).digest("hex")
}

export function safeEqualHex(hexA: string, hexB: string): boolean {
    if (typeof hexA !== "string" || typeof hexB !== "string") return false
    if (hexA.length === 0 || hexA.length !== hexB.length) return false
    if (!/^[0-9a-f]+$/i.test(hexA) || !/^[0-9a-f]+$/i.test(hexB)) return false
    const a = Buffer.from(hexA, "hex")
    const b = Buffer.from(hexB, "hex")
    if (a.length === 0 || a.length !== b.length) return false
    return crypto.timingSafeEqual(a, b)
}

export function verifyPresenterToken(rawToken: unknown, storedHash: string): boolean {
    if (typeof rawToken !== "string" || !rawToken || rawToken.length > 128) return false
    if (!/^[A-Za-z0-9_-]+$/.test(rawToken)) return false
    return safeEqualHex(hashPresenterToken(rawToken), storedHash)
}

export function escapeHtml(str: unknown): string {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;")
}

export function escapeJsonForScript(obj: unknown): string {
    return JSON.stringify(obj)
        .replace(/</g, "\\u003c")
        .replace(/>/g, "\\u003e")
        .replace(/&/g, "\\u0026")
        .replace(/\u2028/g, "\\u2028")
        .replace(/\u2029/g, "\\u2029")
}

export function sanitizeLabel(label: unknown): string {
    const s = String(label ?? "").replace(/[\r\n\t]+/g, " ").trim()
    return s.slice(0, MAX_LABEL_LEN) || "Presenter Link"
}

export function sanitizeSlideText(text: unknown): string {
    return String(text ?? "").slice(0, MAX_SLIDE_TEXT_LEN)
}

export function sanitizeLiveSnapshot(raw: Partial<PresenterLiveSnapshot> | null | undefined, nowMs = Date.now()): PresenterLiveSnapshot {
    const src = raw && typeof raw === "object" ? raw : {}
    return {
        title: sanitizeSlideText(src.title).slice(0, 200),
        currentSlide: sanitizeSlideText(src.currentSlide),
        nextSlide: sanitizeSlideText(src.nextSlide),
        itemText: sanitizeSlideText(src.itemText),
        slideIndex: Number.isInteger(src.slideIndex) ? Number(src.slideIndex) : -1,
        totalSlides: Number.isInteger(src.totalSlides) && Number(src.totalSlides) >= 0 ? Number(src.totalSlides) : 0,
        updatedAt: nowMs
    }
}

export function computeHardExpiryMs(createdAtMs: number): number {
    return Number(createdAtMs) + HARD_EXPIRY_MS
}

export function clampExpiryMs(createdAtMs: number, requestedHours?: number): number {
    const hours = Number.isFinite(Number(requestedHours)) && Number(requestedHours) > 0 ? Number(requestedHours) : HARD_EXPIRY_HOURS
    const clampedHours = Math.min(HARD_EXPIRY_HOURS, Math.max(0.25, hours))
    return Math.min(computeHardExpiryMs(createdAtMs), Math.round(createdAtMs + clampedHours * 60 * 60 * 1000))
}

export function createShareRecord(
    input: { label?: string; expiresInHours?: number } = {},
    nowMs = Date.now()
): { record: PresenterShareRecord; rawToken: string } {
    const rawToken = generatePresenterToken()
    const record: PresenterShareRecord = {
        id: `ps-${crypto.randomBytes(6).toString("hex")}`,
        label: sanitizeLabel(input.label),
        tokenHash: hashPresenterToken(rawToken),
        createdAt: nowMs,
        expiresAt: clampExpiryMs(nowMs, input.expiresInHours),
        revokedAt: null
    }
    return { record, rawToken }
}

export function isShareExpired(share: PresenterShareRecord | null | undefined, nowMs = Date.now()): boolean {
    if (!share) return true
    if (share.revokedAt !== null && share.revokedAt !== undefined) return true
    if (!Number.isFinite(share.expiresAt)) return true
    return Number(nowMs) >= share.expiresAt
}

export function formatRemaining(expiresAtMs: number, nowMs = Date.now()): string {
    const rem = Number(expiresAtMs) - Number(nowMs)
    if (!Number.isFinite(rem) || rem <= 0) return "expired"
    const totalMinutes = Math.floor(rem / 60_000)
    const days = Math.floor(totalMinutes / (60 * 24))
    const hours = Math.floor((totalMinutes % (60 * 24)) / 60)
    const minutes = totalMinutes % 60
    if (days > 0) return `expires in ${days}d ${hours}h`
    if (hours > 0) return `expires in ${hours}h ${minutes}m`
    if (minutes > 0) return `expires in ${minutes}m`
    return "expires in <1m"
}

export function buildSecurityHeaders(nonce = ""): Record<string, string> {
    const csp = [
        "default-src 'none'",
        nonce ? `script-src 'nonce-${nonce}'` : "script-src 'none'",
        "style-src 'unsafe-inline'",
        "connect-src 'self'",
        "img-src 'self' data:",
        "font-src 'none'",
        "media-src 'none'",
        "frame-ancestors 'none'",
        "base-uri 'none'",
        "form-action 'none'"
    ].join("; ")
    return {
        "Content-Security-Policy": csp,
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer",
        "Cache-Control": "no-store",
        "Permissions-Policy": "camera=(), microphone=(), geolocation=()"
    }
}

export function buildTailscaleFunnelInfo(presenterPort: number, options: { activeUrl?: string } = {}) {
    const port = Number.isInteger(presenterPort) && presenterPort > 0 && presenterPort <= 65535 ? presenterPort : DEFAULT_PRESENTER_PORT
    const activeUrl = options.activeUrl ? String(options.activeUrl).replace(/\/+$/, "") : ""
    return {
        port,
        active: Boolean(activeUrl),
        publicUrl: activeUrl,
        enableCmd: `tailscale funnel --bg ${port}`,
        disableCmd: "tailscale funnel --bg off",
        statusCmd: "tailscale funnel status",
        warning: activeUrl ? "" : "Funnel is optional and scoped to the presenter port only. Without Funnel, links work on localhost/LAN only."
    }
}

export function createBadTokenLimiter(options: { maxAttempts?: number; windowMs?: number; lockoutMs?: number; now?: () => number } = {}) {
    const maxAttempts = options.maxAttempts ?? DEFAULT_BAD_TOKEN_MAX
    const windowMs = options.windowMs ?? DEFAULT_RATE_WINDOW_MS
    const lockoutMs = options.lockoutMs ?? DEFAULT_LOCKOUT_MS
    const now = options.now ?? (() => Date.now())

    const attempts = new Map<string, number[]>()
    const lockedUntil = new Map<string, number>()

    return {
        isLocked(ip: string): { locked: boolean; retryAfterSec: number } {
            const key = String(ip || "unknown")
            const until = lockedUntil.get(key) || 0
            if (until > now()) {
                return { locked: true, retryAfterSec: Math.max(1, Math.ceil((until - now()) / 1000)) }
            }
            if (until > 0) lockedUntil.delete(key)
            return { locked: false, retryAfterSec: 0 }
        },
        recordFailure(ip: string): { locked: boolean; retryAfterSec?: number; count?: number } {
            const key = String(ip || "unknown")
            const t = now()
            const cutoff = t - windowMs
            const list = (attempts.get(key) || []).filter((ts) => ts > cutoff)
            list.push(t)
            attempts.set(key, list)
            if (list.length >= maxAttempts) {
                lockedUntil.set(key, t + lockoutMs)
                attempts.delete(key)
                return { locked: true, retryAfterSec: Math.max(1, Math.ceil(lockoutMs / 1000)) }
            }
            return { locked: false, count: list.length }
        },
        recordSuccess(ip: string): void {
            attempts.delete(String(ip || "unknown"))
        }
    }
}

export function renderExpiredPage(): string {
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Link Expired — My Worship</title>
  <style>
    body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center;
      background:#0b0e14; color:#f8fafc; font-family:system-ui,-apple-system,sans-serif; padding:24px; }
    .card { max-width:440px; width:100%; background:#151a24; border:1px solid #2b3344;
      border-radius:12px; padding:28px; text-align:center; }
    h1 { margin:0 0 12px; font-size:22px; color:#f87171; }
    p { margin:0; color:#cbd5e1; line-height:1.5; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Link Expired</h1>
    <p>This link has expired or been revoked. Ask the operator for a new link.</p>
  </div>
</body>
</html>`
}

export function renderNotFoundPage(): string {
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Not Found — My Worship</title>
  <style>
    body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center;
      background:#0b0e14; color:#f8fafc; font-family:system-ui,-apple-system,sans-serif; padding:24px; }
    .card { max-width:420px; width:100%; background:#151a24; border:1px solid #2b3344;
      border-radius:12px; padding:28px; text-align:center; }
    h1 { margin:0 0 12px; font-size:20px; }
    p { margin:0; color:#94a3b8; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Not Found</h1>
    <p>Invalid presenter link.</p>
  </div>
</body>
</html>`
}

export function renderPresenterHtml(payload: PresenterPagePayload, token: string, nonce: string): string {
    const safeLabel = escapeHtml(payload.label)
    const safeRemaining = escapeHtml(payload.remainingText)
    const safeTitle = escapeHtml(payload.live.title || "Waiting for live slide…")
    const safeCurrent = escapeHtml(payload.live.currentSlide || "—")
    const safeNext = escapeHtml(payload.live.nextSlide || "")
    const safeItemText = escapeHtml(payload.live.itemText || "")
    const bootstrapJson = escapeJsonForScript(payload)
    const safeBasePath = `/p/${encodeURIComponent(token)}`

    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${safeLabel} — My Worship Presenter</title>
  <style>
    :root { --bg:#080a0f; --panel:#121620; --border:#262d3d; --text:#f8fafc; --muted:#94a3b8; --accent:#3b82f6; --live:#22c55e; }
    * { box-sizing:border-box; }
    body { margin:0; background:var(--bg); color:var(--text); font-family:system-ui,-apple-system,sans-serif; min-height:100vh; display:flex; flex-direction:column; }
    header { position:sticky; top:0; z-index:5; background:#0d111a; border-bottom:1px solid var(--border); padding:12px 18px; display:flex; flex-wrap:wrap; gap:10px; align-items:center; justify-content:space-between; }
    .h-title { font-size:16px; font-weight:700; }
    .h-meta { font-size:12px; color:var(--muted); }
    .live-pill { display:inline-flex; align-items:center; gap:6px; font-size:11px; font-weight:700; letter-spacing:0.05em; text-transform:uppercase; padding:3px 10px; border-radius:999px; background:#052e16; color:#86efac; border:1px solid #166534; }
    .live-dot { width:7px; height:7px; border-radius:50%; background:var(--live); }
    main { flex:1; max-width:980px; width:100%; margin:0 auto; padding:20px 18px 36px; display:flex; flex-direction:column; gap:16px; }
    .item-title { font-size:18px; font-weight:700; color:#93c5fd; margin:0; }
    .slide-card { background:var(--panel); border:1px solid var(--border); border-radius:12px; padding:22px 24px; }
    .slide-card.current { border-color:var(--live); border-width:2px; background:#0d1915; }
    .card-label { font-size:12px; font-weight:700; text-transform:uppercase; letter-spacing:0.06em; color:var(--muted); margin-bottom:10px; display:flex; justify-content:space-between; }
    .current-text { font-size:clamp(28px, 5vw, 48px); line-height:1.25; font-weight:600; white-space:pre-wrap; word-break:break-word; color:#ffffff; margin:0; }
    .next-text { font-size:clamp(18px, 3vw, 26px); line-height:1.35; white-space:pre-wrap; word-break:break-word; color:#cbd5e1; margin:0; }
    .full-text { font-size:16px; line-height:1.55; white-space:pre-wrap; word-break:break-word; color:#94a3b8; margin:0; }
    .hidden { display:none; }
  </style>
</head>
<body>
  <header>
    <div>
      <div class="h-title" id="p-label">${safeLabel}</div>
      <div class="h-meta" id="p-meta">${safeRemaining}</div>
    </div>
    <span class="live-pill"><span class="live-dot"></span><span id="p-conn">Live</span></span>
  </header>
  <main>
    <h1 class="item-title" id="p-title">${safeTitle}</h1>
    <section class="slide-card current">
      <div class="card-label"><span>Current Slide</span><span id="p-counter"></span></div>
      <p class="current-text" id="p-current">${safeCurrent}</p>
    </section>
    <section class="slide-card${safeNext ? "" : " hidden"}" id="p-next-card">
      <div class="card-label"><span>Next Slide</span></div>
      <p class="next-text" id="p-next">${safeNext || "—"}</p>
    </section>
    <section class="slide-card${safeItemText ? "" : " hidden"}" id="p-full-card">
      <div class="card-label"><span>Full Scripture / Lyrics</span></div>
      <p class="full-text" id="p-full">${safeItemText}</p>
    </section>
  </main>
  <script nonce="${escapeHtml(nonce)}">
    (function () {
      const BASE = ${JSON.stringify(safeBasePath)};
      let state = ${bootstrapJson};
      const elMeta = document.getElementById("p-meta");
      const elConn = document.getElementById("p-conn");
      const elTitle = document.getElementById("p-title");
      const elCounter = document.getElementById("p-counter");
      const elCurrent = document.getElementById("p-current");
      const elNext = document.getElementById("p-next");
      const elNextCard = document.getElementById("p-next-card");
      const elFull = document.getElementById("p-full");
      const elFullCard = document.getElementById("p-full-card");

      function render(s) {
        if (!s || !s.live) return;
        elMeta.textContent = s.remainingText || "";
        elTitle.textContent = s.live.title || "Waiting for live slide…";
        if (s.live.totalSlides > 0 && s.live.slideIndex >= 0) {
          elCounter.textContent = (s.live.slideIndex + 1) + " / " + s.live.totalSlides;
        } else {
          elCounter.textContent = "";
        }
        elCurrent.textContent = s.live.currentSlide || "—";
        if (s.live.nextSlide) {
          elNext.textContent = s.live.nextSlide;
          elNextCard.classList.remove("hidden");
        } else {
          elNextCard.classList.add("hidden");
        }
        if (s.live.itemText) {
          elFull.textContent = s.live.itemText;
          elFullCard.classList.remove("hidden");
        } else {
          elFullCard.classList.add("hidden");
        }
      }

      async function poll() {
        try {
          const res = await fetch(BASE + "/state", { cache: "no-store" });
          if (res.status === 410) {
            elConn.textContent = "Expired";
            elCurrent.textContent = "This link has expired or been revoked.";
            return;
          }
          if (!res.ok) {
            elConn.textContent = "Offline";
            return;
          }
          const data = await res.json();
          if (data && data.ok && data.state) {
            state = data.state;
            elConn.textContent = "Live";
            render(state);
          }
        } catch {
          elConn.textContent = "Offline";
        }
      }

      render(state);
      setInterval(poll, 1500);
    })();
  </script>
</body>
</html>`
}
