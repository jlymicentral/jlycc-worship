// Isolated localhost HTTP server for My Worship presenter share links.
// Default OFF. NEVER serves operator Remote, API, Stage, or file-system routes.

import crypto from "node:crypto"
import http from "node:http"
import { URL } from "node:url"
import {
    buildSecurityHeaders,
    buildTailscaleFunnelInfo,
    createBadTokenLimiter,
    createShareRecord,
    DEFAULT_PRESENTER_HOST,
    DEFAULT_PRESENTER_PORT,
    emptyLiveSnapshot,
    formatRemaining,
    isShareExpired,
    renderExpiredPage,
    renderNotFoundPage,
    renderPresenterHtml,
    sanitizeLiveSnapshot,
    verifyPresenterToken,
    type PresenterLiveSnapshot,
    type PresenterPagePayload,
    type PresenterShareRecord
} from "./presenterShare"

export interface PresenterServerStatus {
    running: boolean
    host: string
    port: number
    shares: Array<{ id: string; label: string; createdAt: number; expiresAt: number; revokedAt: number | null; remainingText: string }>
    funnel: ReturnType<typeof buildTailscaleFunnelInfo>
}

export interface PresenterServerOptions {
    host?: string
    port?: number
    now?: () => number
    badTokenMaxAttempts?: number
    badTokenWindowMs?: number
    badTokenLockoutMs?: number
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown, extraHeaders: Record<string, string> = {}) {
    const body = JSON.stringify(payload)
    res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": Buffer.byteLength(body, "utf8"),
        ...buildSecurityHeaders(""),
        ...extraHeaders
    })
    res.end(body)
}

function sendHtml(res: http.ServerResponse, status: number, html: string, nonce = "") {
    res.writeHead(status, {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Length": Buffer.byteLength(html, "utf8"),
        ...buildSecurityHeaders(nonce)
    })
    res.end(html)
}

export function createPresenterServer(options: PresenterServerOptions = {}) {
    const host = options.host || DEFAULT_PRESENTER_HOST
    let port = options.port ?? DEFAULT_PRESENTER_PORT
    const now = options.now ?? (() => Date.now())

    let httpServer: http.Server | null = null
    let running = false
    let shares: PresenterShareRecord[] = []
    let live: PresenterLiveSnapshot = emptyLiveSnapshot()

    const badTokenLimiter = createBadTokenLimiter({
        maxAttempts: options.badTokenMaxAttempts,
        windowMs: options.badTokenWindowMs,
        lockoutMs: options.badTokenLockoutMs,
        now
    })

    function findByToken(rawToken: string): PresenterShareRecord | null {
        for (const share of shares) {
            if (verifyPresenterToken(rawToken, share.tokenHash)) return share
        }
        return null
    }

    function buildPayload(share: PresenterShareRecord): PresenterPagePayload {
        return {
            label: share.label,
            remainingText: formatRemaining(share.expiresAt, now()),
            live
        }
    }

    function parsePresenterPath(pathname: string): { token: string; sub: "page" | "state" } | null {
        const m = pathname.match(/^\/p\/([A-Za-z0-9_-]{1,128})(?:\/(state))?\/?$/)
        if (!m) return null
        return { token: m[1], sub: m[2] === "state" ? "state" : "page" }
    }

    function handleRequest(req: http.IncomingMessage, res: http.ServerResponse) {
        const method = String(req.method || "GET").toUpperCase()
        const ip = req.socket?.remoteAddress || "unknown"
        let pathname = "/"
        try {
            const url = new URL(req.url || "/", `http://${req.headers.host || host}`)
            pathname = url.pathname
        } catch {
            sendJson(res, 400, { ok: false, error: "Bad request." })
            return
        }

        if (method === "GET" && pathname === "/health") {
            sendJson(res, 200, { ok: true, service: "my-worship-presenter" })
            return
        }

        const parsed = parsePresenterPath(pathname)
        if (!parsed) {
            sendJson(res, 403, { ok: false, error: "Forbidden on presenter port." })
            return
        }

        const lock = badTokenLimiter.isLocked(ip)
        if (lock.locked) {
            sendJson(res, 429, { ok: false, error: "Too many invalid attempts. Try again later." }, { "Retry-After": String(lock.retryAfterSec) })
            return
        }

        const share = findByToken(parsed.token)
        if (!share) {
            const fail = badTokenLimiter.recordFailure(ip)
            if (fail.locked) {
                sendJson(res, 429, { ok: false, error: "Too many invalid attempts. Locked out." }, { "Retry-After": String(fail.retryAfterSec) })
                return
            }
            if (parsed.sub === "page" && method === "GET") sendHtml(res, 404, renderNotFoundPage())
            else sendJson(res, 404, { ok: false, error: "Invalid presenter link." })
            return
        }
        badTokenLimiter.recordSuccess(ip)

        if (isShareExpired(share, now())) {
            if (parsed.sub === "page" && method === "GET") sendHtml(res, 410, renderExpiredPage())
            else sendJson(res, 410, { ok: false, error: "This link has expired or been revoked." })
            return
        }

        if (parsed.sub === "page" && method === "GET") {
            const nonce = crypto.randomBytes(12).toString("base64")
            sendHtml(res, 200, renderPresenterHtml(buildPayload(share), parsed.token, nonce), nonce)
            return
        }

        if (parsed.sub === "state" && method === "GET") {
            sendJson(res, 200, { ok: true, state: buildPayload(share) })
            return
        }

        sendJson(res, 405, { ok: false, error: "Method not allowed." })
    }

    async function start(requestedPort?: number): Promise<{ host: string; port: number }> {
        if (running && httpServer) return { host, port }
        const listenPort = requestedPort !== undefined ? requestedPort : port
        return new Promise((resolve, reject) => {
            const srv = http.createServer(handleRequest)
            srv.once("error", reject)
            srv.listen(listenPort, host, () => {
                httpServer = srv
                running = true
                const addr = srv.address()
                port = typeof addr === "object" && addr ? addr.port : listenPort
                resolve({ host, port })
            })
        })
    }

    async function stop(): Promise<void> {
        if (!httpServer) {
            running = false
            return
        }
        const srv = httpServer
        httpServer = null
        running = false
        await new Promise<void>((resolve) => srv.close(() => resolve()))
    }

    function createLink(input: { label?: string; expiresInHours?: number } = {}) {
        const { record, rawToken } = createShareRecord(input, now())
        shares = [record, ...shares].slice(0, 50)
        return {
            id: record.id,
            label: record.label,
            expiresAt: record.expiresAt,
            remainingText: formatRemaining(record.expiresAt, now()),
            url: `http://${host}:${port}/p/${rawToken}`
        }
    }

    function revokeLink(id: string): boolean {
        const idx = shares.findIndex((s) => s.id === id)
        if (idx === -1) return false
        shares[idx] = { ...shares[idx], revokedAt: now() }
        return true
    }

    function updateLive(snapshot: Partial<PresenterLiveSnapshot>) {
        live = sanitizeLiveSnapshot(snapshot, now())
    }

    function getStatus(): PresenterServerStatus {
        const t = now()
        return {
            running,
            host,
            port,
            shares: shares
                .filter((s) => !s.revokedAt)
                .map((s) => ({
                    id: s.id,
                    label: s.label,
                    createdAt: s.createdAt,
                    expiresAt: s.expiresAt,
                    revokedAt: s.revokedAt,
                    remainingText: formatRemaining(s.expiresAt, t)
                })),
            funnel: buildTailscaleFunnelInfo(port)
        }
    }

    return { start, stop, createLink, revokeLink, updateLive, getStatus }
}

// Lazy singleton for Electron main process (default OFF until user clicks Start in Settings > Share)
let singleton: ReturnType<typeof createPresenterServer> | null = null
export function getPresenterServer() {
    if (!singleton) singleton = createPresenterServer()
    return singleton
}
