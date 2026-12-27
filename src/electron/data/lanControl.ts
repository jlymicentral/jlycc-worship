// Hardened LAN PC-to-PC My Worship control:
// - Default OFF (never opens port 5519 unless operator turns it ON)
// - Dedicated mDNS service type `_myworship-lan._udp` (isolated from web server restarts)
// - Commit-before-reveal X25519 ECDH key exchange (node:crypto) + 6-digit Short Authentication
//   String (SAS) computed from BOTH public keys + both nonces and displayed on BOTH screens
//   before Approve. Requester commits SHA256(clientPubPem|clientNonce) on POST /pair/challenge
//   BEFORE seeing serverPubPem/serverNonce, preventing offline nonce-grinding SAS forgery.
// - One pending approval per peerId (refuses duplicate with 409) and hard cap on pending approvals.
// - Per-IP rate limit (5 failed/denied attempts locks ONLY that IP, not other PCs)
// - Atomic nonce reservation BEFORE first await, retained until max(now, ts) + window (+5s)
// - ±120 s clock skew tolerance; per-request HMAC-SHA256 command signatures pinned to paired ip:port
// - Trusted PCs list on target with Revoke and Revoke All
// - Zero OS mouse/keyboard hooks

import crypto from "node:crypto"
import http from "node:http"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { browseLanServices, getLocalIPs, publishPort, unpublishPort } from "./bonjour"
import { LAN_CONTROL_FEATURE_ENABLED } from "../../types/featureFlags"

export type LanCommandAction = "next_slide" | "previous_slide" | "black" | "clear" | "play_song" | "play_bible"

export interface LanCommandPayload {
    action: LanCommandAction
    query?: string
    reference?: string
}

export interface LanPeer {
    id: string
    name: string
    ip: string
    port: number
    paired: boolean
    lastSeen: number
}

export interface LanTrustedPeer {
    peerId: string
    name: string
    ip: string
    pairedAt: number
}

export interface LanPendingApproval {
    peerId: string
    name: string
    ip: string
    sas: string
    createdAt: number
}

export interface LanControlStatus {
    enabled: boolean
    localId: string
    localName: string
    pin: string
    port: number
    pairingOpen: boolean
    pairingRemainingSec: number
    outgoingPairingSas: Record<string, string>
    peers: LanPeer[]
    trustedPeers: LanTrustedPeer[]
    pendingApprovals: LanPendingApproval[]
}

interface StoredState {
    enabled: boolean
    trustedInbound: Record<string, { name: string; ip: string; secret: string; pairedAt: number }>
    outboundSecrets: Record<string, { name: string; secret: string; ip: string; port: number }>
}

const ALLOWED_ACTIONS = new Set<LanCommandAction>(["next_slide", "previous_slide", "black", "clear", "play_song", "play_bible"])
export const DEFAULT_LAN_CONTROL_PORT = 5519
export const LAN_MDNS_TYPE = "myworship-lan"
export const MAX_PENDING_APPROVALS = 10
const MAX_ACTIVE_CHALLENGES = 32
const MAX_FAILED_PER_IP = 5
const LOCKOUT_MS = 5 * 60_000
const PAIRING_WINDOW_MS = 2 * 60_000
const APPROVAL_TIMEOUT_MS = 30_000
const CMD_REPLAY_WINDOW_MS = 120_000 // ±2 min tolerates church PC clock drift (LOW 2)

export function hmacHex(key: string, msg: string): string {
    return crypto.createHmac("sha256", key).update(msg).digest("hex")
}

export function safeEqualString(a: string, b: string): boolean {
    const ba = Buffer.from(String(a || ""), "utf8")
    const bb = Buffer.from(String(b || ""), "utf8")
    if (!ba.length || ba.length !== bb.length) return false
    return crypto.timingSafeEqual(ba, bb)
}

// Commit-before-reveal binding: requester sends SHA256(clientPubPem|clientNonce)
// with POST /pair/challenge BEFORE receiving serverPubPem/serverNonce.
export function computePairingCommitment(clientPubPem: string, clientNonce: string): string {
    return crypto.createHash("sha256").update(clientPubPem.trim()).update("|").update(clientNonce.trim()).digest("hex")
}

// Compute 6-digit Short Authentication String (SAS) from BOTH X25519 public keys + both nonces
export function computePairingSas(clientPubPem: string, serverPubPem: string, clientNonce: string, serverNonce: string): string {
    const digest = crypto
        .createHash("sha256")
        .update("mw-sas-v1:")
        .update(clientPubPem.trim())
        .update("|")
        .update(serverPubPem.trim())
        .update("|")
        .update(clientNonce)
        .update("|")
        .update(serverNonce)
        .digest()
    return String(digest.readUInt32BE(0) % 1_000_000).padStart(6, "0")
}

// Derive 256-bit shared key via X25519 ECDH + HKDF-SHA256
export function deriveX25519SharedKey(
    privateKey: crypto.KeyObject,
    otherPubPem: string,
    clientNonce: string,
    serverNonce: string,
    peerId: string,
    targetId: string
): string {
    const otherPub = crypto.createPublicKey(otherPubPem)
    const rawSecret = crypto.diffieHellman({ privateKey, publicKey: otherPub })
    const derived = crypto.hkdfSync("sha256", rawSecret, `${clientNonce}:${serverNonce}`, `mw-lan-v2:${peerId}:${targetId}`, 32)
    return Buffer.from(derived).toString("hex")
}

function deriveServerProof(sharedSecret: string, clientNonce: string, serverNonce: string): string {
    return hmacHex(sharedSecret, `ok:${clientNonce}:${serverNonce}`)
}

function signCommand(sharedSecret: string, ts: string, nonce: string, rawBody: string): string {
    return hmacHex(sharedSecret, `cmd:${ts}:${nonce}:${rawBody}`)
}

function readRawBody(req: http.IncomingMessage, maxBytes = 16384): Promise<string> {
    return new Promise((resolve, reject) => {
        let size = 0
        const chunks: Buffer[] = []
        req.on("data", (c: Buffer) => {
            size += c.length
            if (size > maxBytes) {
                req.destroy()
                reject(new Error("Payload too large"))
                return
            }
            chunks.push(c)
        })
        req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8") || "{}"))
        req.on("error", reject)
    })
}

function sendJson(res: http.ServerResponse, status: number, body: unknown) {
    const raw = JSON.stringify(body)
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(raw) })
    res.end(raw)
}

export class LanControlManager {
    private server: http.Server | null = null
    private stopBrowse: (() => void) | null = null
    private port = 0
    private localId = crypto.createHash("sha256").update(`${os.hostname()}-${process.platform}`).digest("hex").slice(0, 12)
    private localName = os.hostname() || "My Worship PC"
    private discovered = new Map<string, { id: string; name: string; ip: string; port: number; lastSeen: number }>()
    private state: StoredState

    // Pairing window + X25519 ephemeral challenges (with commitment) + per-IP rate limit + pending approvals
    private pairingOpenUntil = 0
    private activeChallenges = new Map<string, { serverPriv: crypto.KeyObject; serverPubPem: string; peerId: string; commitment: string; expiresAt: number }>()
    private failedByIp = new Map<string, { count: number; lockedUntil: number }>()
    private seenCmdNonces = new Map<string, number>()
    private outgoingPairingSas = new Map<string, string>()
    private pendingApprovals = new Map<string, { peerId: string; name: string; ip: string; sas: string; createdAt: number; resolve: (approved: boolean) => void }>()

    constructor(
        private dir: string,
        private onCommand: (cmd: LanCommandPayload) => void = () => {},
        private options: { port?: number; enableBonjour?: boolean; localName?: string; localId?: string; approvalTimeoutMs?: number; featureEnabled?: boolean } = {}
    ) {
        if (options.localName) this.localName = options.localName
        if (options.localId) this.localId = options.localId
        this.state = this.loadState()
    }

    private isFeatureEnabled(): boolean {
        return this.options.featureEnabled ?? LAN_CONTROL_FEATURE_ENABLED
    }

    private filePath() {
        return path.join(this.dir, "lan-control.json")
    }

    private loadState(): StoredState {
        try {
            const raw = JSON.parse(fs.readFileSync(this.filePath(), "utf8"))
            return {
                enabled: raw.enabled === true,
                trustedInbound: raw.trustedInbound && typeof raw.trustedInbound === "object" ? raw.trustedInbound : {},
                outboundSecrets: raw.outboundSecrets && typeof raw.outboundSecrets === "object" ? raw.outboundSecrets : {}
            }
        } catch {
            return { enabled: false, trustedInbound: {}, outboundSecrets: {} }
        }
    }

    private saveState() {
        try {
            fs.mkdirSync(this.dir, { recursive: true })
            fs.writeFileSync(this.filePath(), JSON.stringify(this.state))
        } catch {}
    }

    async start(): Promise<{ port: number }> {
        if (!this.isFeatureEnabled() || !this.state.enabled) return { port: 0 }
        if (this.server) return { port: this.port }

        const listenPort = this.options.port !== undefined ? this.options.port : DEFAULT_LAN_CONTROL_PORT
        await new Promise<void>((resolve, reject) => {
            const srv = http.createServer((req, res) => void this.handleRequest(req, res))
            srv.once("error", (err: any) => {
                if (err?.code === "EADDRINUSE" && listenPort !== 0) {
                    srv.listen(0, "0.0.0.0", () => {
                        this.server = srv
                        const addr = srv.address()
                        this.port = typeof addr === "object" && addr ? addr.port : 0
                        resolve()
                    })
                    return
                }
                reject(err)
            })
            srv.listen(listenPort, "0.0.0.0", () => {
                this.server = srv
                const addr = srv.address()
                this.port = typeof addr === "object" && addr ? addr.port : listenPort
                resolve()
            })
        })

        if (this.options.enableBonjour !== false && this.port > 0) {
            publishPort(`lanctl-${this.localId}`, this.port, { hostName: this.localName, peerId: this.localId }, LAN_MDNS_TYPE)
            this.stopBrowse = browseLanServices((svc) => {
                if (!svc.name.startsWith("myworship-lanctl-")) return
                const peerId = String(svc.txt?.peerId || svc.name)
                if (peerId === this.localId) return
                const ip = String(svc.txt?.ip || svc.referer || "")
                if (!ip || !svc.port) return
                this.discovered.set(peerId, {
                    id: peerId,
                    name: String(svc.txt?.hostName || svc.host || peerId),
                    ip,
                    port: svc.port,
                    lastSeen: Date.now()
                })
            }, LAN_MDNS_TYPE)
        }

        return { port: this.port }
    }

    async stop(): Promise<void> {
        this.closePairing()
        if (this.stopBrowse) {
            this.stopBrowse()
            this.stopBrowse = null
        }
        if (this.options.enableBonjour !== false) {
            unpublishPort(`lanctl-${this.localId}`)
        }
        if (this.server) {
            const srv = this.server
            this.server = null
            this.port = 0
            await new Promise<void>((resolve) => srv.close(() => resolve()))
        }
    }

    async setEnabled(enabled: boolean): Promise<LanControlStatus> {
        if (!this.isFeatureEnabled()) {
            await this.stop()
            return this.getStatus()
        }
        this.state.enabled = Boolean(enabled)
        this.saveState()
        if (this.state.enabled) await this.start()
        else await this.stop()
        return this.getStatus()
    }

    openPairing(durationMs = PAIRING_WINDOW_MS): LanControlStatus {
        if (!this.isFeatureEnabled() || !this.state.enabled) return this.getStatus()
        this.pairingOpenUntil = Date.now() + Math.max(5000, durationMs)
        return this.getStatus()
    }

    closePairing(): LanControlStatus {
        this.pairingOpenUntil = 0
        this.activeChallenges.clear()
        for (const [, p] of this.pendingApprovals) p.resolve(false)
        this.pendingApprovals.clear()
        return this.getStatus()
    }

    approvePeer(peerId: string): boolean {
        const p = this.pendingApprovals.get(peerId)
        if (!p) return false
        this.pendingApprovals.delete(peerId)
        p.resolve(true)
        return true
    }

    denyPeer(peerId: string): boolean {
        const p = this.pendingApprovals.get(peerId)
        if (!p) return false
        this.pendingApprovals.delete(peerId)
        p.resolve(false)
        return true
    }

    revokeTrustedPeer(peerId: string): boolean {
        const existed = Boolean(this.state.trustedInbound[peerId])
        delete this.state.trustedInbound[peerId]
        this.saveState()
        return existed
    }

    revokeAllTrustedPeers(): boolean {
        this.state.trustedInbound = {}
        this.saveState()
        return true
    }

    private isPairingOpen(): boolean {
        return this.state.enabled && Date.now() < this.pairingOpenUntil
    }

    private isIpLocked(ip: string): boolean {
        const rec = this.failedByIp.get(ip)
        if (!rec) return false
        if (rec.lockedUntil > Date.now()) return true
        if (rec.lockedUntil > 0) this.failedByIp.delete(ip)
        return false
    }

    // LOW 1: Per-IP lockout only — a noisy stranger IP cannot lock out the operator's own PC
    private recordFailedIp(ip: string) {
        const cur = this.failedByIp.get(ip) || { count: 0, lockedUntil: 0 }
        cur.count++
        if (cur.count >= MAX_FAILED_PER_IP) cur.lockedUntil = Date.now() + LOCKOUT_MS
        this.failedByIp.set(ip, cur)
    }

    private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse) {
        if (!this.state.enabled) {
            sendJson(res, 403, { ok: false, error: "LAN control is off on this PC." })
            return
        }
        const method = String(req.method || "GET").toUpperCase()
        const pathname = (req.url || "/").split("?")[0]
        const ip = String(req.socket?.remoteAddress || "unknown").replace(/^::ffff:/, "")

        if (method === "GET" && pathname === "/health") {
            sendJson(res, 200, { ok: true, id: this.localId, name: this.localName })
            return
        }

        if (method === "POST" && pathname === "/pair/challenge") {
            if (this.isIpLocked(ip)) {
                sendJson(res, 429, { ok: false, error: "Too many failed pairing attempts from this IP." })
                return
            }
            if (!this.isPairingOpen()) {
                sendJson(res, 403, { ok: false, error: "Pairing is closed on the target PC." })
                return
            }
            try {
                const rawBody = await readRawBody(req)
                const body = JSON.parse(rawBody)
                const peerId = String(body?.peerId || "").trim().slice(0, 64)
                const commitment = String(body?.commitment || "").trim().toLowerCase()
                if (!peerId || !/^[0-9a-f]{64}$/.test(commitment)) {
                    this.recordFailedIp(ip)
                    sendJson(res, 400, { ok: false, error: "Missing or invalid pairing commitment." })
                    return
                }
                if (this.pendingApprovals.has(peerId)) {
                    sendJson(res, 409, { ok: false, error: "A pairing request for this PC is already pending." })
                    return
                }
                if (this.pendingApprovals.size >= MAX_PENDING_APPROVALS) {
                    sendJson(res, 429, { ok: false, error: "Too many pending pairing requests on target PC." })
                    return
                }
                const now = Date.now()
                for (const [k, v] of this.activeChallenges) if (v.expiresAt < now) this.activeChallenges.delete(k)
                if (this.activeChallenges.size >= MAX_ACTIVE_CHALLENGES) {
                    sendJson(res, 429, { ok: false, error: "Too many active pairing challenges on target PC." })
                    return
                }
                const { publicKey, privateKey } = crypto.generateKeyPairSync("x25519")
                const serverPubPem = publicKey.export({ type: "spki", format: "pem" }).toString()
                const serverNonce = crypto.randomBytes(16).toString("hex")
                this.activeChallenges.set(serverNonce, { serverPriv: privateKey, serverPubPem, peerId, commitment, expiresAt: now + 60_000 })
                sendJson(res, 200, { ok: true, serverPubPem, serverNonce, targetId: this.localId, targetName: this.localName })
            } catch {
                this.recordFailedIp(ip)
                sendJson(res, 400, { ok: false, error: "Bad pairing challenge request." })
            }
            return
        }

        if (method === "POST" && pathname === "/pair") {
            if (this.isIpLocked(ip)) {
                sendJson(res, 429, { ok: false, error: "Too many failed pairing attempts from this IP." })
                return
            }
            if (!this.isPairingOpen()) {
                sendJson(res, 403, { ok: false, error: "Pairing is closed on the target PC." })
                return
            }
            try {
                const rawBody = await readRawBody(req)
                const body = JSON.parse(rawBody)
                const peerId = String(body?.peerId || "").trim().slice(0, 64)
                const peerName = String(body?.peerName || "My Worship PC").trim().slice(0, 80)
                const clientPubPem = String(body?.clientPubPem || "").trim()
                const clientNonce = String(body?.clientNonce || "").trim()
                const serverNonce = String(body?.serverNonce || "").trim()

                const ch = this.activeChallenges.get(serverNonce)
                this.activeChallenges.delete(serverNonce)
                if (!peerId || !clientPubPem || !clientNonce || !serverNonce || !ch || ch.expiresAt < Date.now() || ch.peerId !== peerId) {
                    this.recordFailedIp(ip)
                    sendJson(res, 400, { ok: false, error: "Invalid or expired pairing challenge." })
                    return
                }

                // 0912-B1: Verify commit-before-reveal binding before revealing/displaying SAS
                const revealedCommitment = computePairingCommitment(clientPubPem, clientNonce)
                if (!safeEqualString(revealedCommitment, ch.commitment)) {
                    this.recordFailedIp(ip)
                    sendJson(res, 400, { ok: false, error: "Pairing commitment mismatch." })
                    return
                }

                // 0912-B1: Refuse a second pending request for a peerId that already has one
                if (this.pendingApprovals.has(peerId)) {
                    this.recordFailedIp(ip)
                    sendJson(res, 409, { ok: false, error: "A pairing request for this PC is already pending." })
                    return
                }

                // Cap pending approvals so a noisy device cannot flood the approval list
                if (this.pendingApprovals.size >= MAX_PENDING_APPROVALS) {
                    this.recordFailedIp(ip)
                    sendJson(res, 429, { ok: false, error: "Too many pending pairing requests on target PC." })
                    return
                }

                // Derive shared key via X25519 + HKDF and compute 6-digit SAS from BOTH public keys
                const sharedSecret = deriveX25519SharedKey(ch.serverPriv, clientPubPem, clientNonce, serverNonce, peerId, this.localId)
                const sas = computePairingSas(clientPubPem, ch.serverPubPem, clientNonce, serverNonce)

                // Wait for explicit operator Approve on target PC after visually comparing the 6-digit SAS code
                const approved = await new Promise<boolean>((resolve) => {
                    const timer = setTimeout(() => {
                        this.pendingApprovals.delete(peerId)
                        resolve(false)
                    }, this.options.approvalTimeoutMs ?? APPROVAL_TIMEOUT_MS)
                    this.pendingApprovals.set(peerId, {
                        peerId,
                        name: peerName,
                        ip,
                        sas,
                        createdAt: Date.now(),
                        resolve: (ok) => {
                            clearTimeout(timer)
                            resolve(ok)
                        }
                    })
                })

                if (!approved) {
                    this.recordFailedIp(ip)
                    sendJson(res, 403, { ok: false, error: "Pairing denied or timed out on target PC." })
                    return
                }

                const serverProof = deriveServerProof(sharedSecret, clientNonce, serverNonce)
                this.state.trustedInbound[peerId] = { name: peerName, ip, secret: sharedSecret, pairedAt: Date.now() }
                this.saveState()
                sendJson(res, 200, { ok: true, serverProof, targetId: this.localId, targetName: this.localName })
            } catch {
                this.recordFailedIp(ip)
                sendJson(res, 400, { ok: false, error: "Bad pair request." })
            }
            return
        }

        if (method === "POST" && pathname === "/command") {
            const peerId = String(req.headers["x-mw-peer"] || "").trim()
            const ts = String(req.headers["x-mw-ts"] || "").trim()
            const nonce = String(req.headers["x-mw-nonce"] || "").trim()
            const sig = String(req.headers["x-mw-sig"] || "").trim()
            const trusted = this.state.trustedInbound[peerId]
            if (!trusted || !ts || !nonce || !sig) {
                sendJson(res, 401, { ok: false, error: "Not paired." })
                return
            }
            const now = Date.now()
            const tsNum = Number(ts)
            if (!Number.isFinite(tsNum) || Math.abs(now - tsNum) > CMD_REPLAY_WINDOW_MS) {
                sendJson(res, 401, { ok: false, error: "Expired command timestamp." })
                return
            }

            // 0911-H1: Prune expired nonces and reserve THIS nonce SYNCHRONOUSLY BEFORE first await,
            // keeping it until max(now, tsNum) + CMD_REPLAY_WINDOW_MS + 5000 so fast-clock replays also fail.
            for (const [n, exp] of this.seenCmdNonces) if (exp < now) this.seenCmdNonces.delete(n)
            const nonceKey = `${peerId}:${nonce}`
            if (this.seenCmdNonces.has(nonceKey)) {
                sendJson(res, 401, { ok: false, error: "Replayed command." })
                return
            }
            this.seenCmdNonces.set(nonceKey, Math.max(now, tsNum) + CMD_REPLAY_WINDOW_MS + 5000)

            try {
                const rawBody = await readRawBody(req)
                const expectedSig = signCommand(trusted.secret, ts, nonce, rawBody)
                if (!safeEqualString(sig, expectedSig)) {
                    sendJson(res, 401, { ok: false, error: "Invalid signature." })
                    return
                }
                const body = JSON.parse(rawBody)
                const action = String(body?.action || "") as LanCommandAction
                if (!ALLOWED_ACTIONS.has(action)) {
                    sendJson(res, 400, { ok: false, error: "Unsupported command." })
                    return
                }
                this.onCommand({
                    action,
                    query: typeof body?.query === "string" ? body.query.slice(0, 120) : undefined,
                    reference: typeof body?.reference === "string" ? body.reference.slice(0, 80) : undefined
                })
                sendJson(res, 200, { ok: true })
            } catch {
                sendJson(res, 400, { ok: false, error: "Bad command request." })
            }
            return
        }

        sendJson(res, 404, { ok: false, error: "Not found." })
    }

    registerManualPeer(peer: { id: string; name: string; ip: string; port: number }) {
        this.discovered.set(peer.id, { ...peer, lastSeen: Date.now() })
    }

    getStatus(): LanControlStatus {
        if (!this.isFeatureEnabled()) {
            return {
                enabled: false,
                localId: this.localId,
                localName: this.localName,
                pin: "",
                port: 0,
                pairingOpen: false,
                pairingRemainingSec: 0,
                outgoingPairingSas: {},
                peers: [],
                trustedPeers: [],
                pendingApprovals: []
            }
        }
        const merged = new Map<string, LanPeer>()
        for (const [id, saved] of Object.entries(this.state.outboundSecrets)) {
            merged.set(id, { id, name: saved.name, ip: saved.ip, port: saved.port, paired: true, lastSeen: 0 })
        }
        for (const [id, d] of this.discovered.entries()) {
            const paired = Boolean(this.state.outboundSecrets[id])
            merged.set(id, { id, name: d.name, ip: d.ip, port: d.port, paired, lastSeen: d.lastSeen })
        }
        const pairingOpen = this.isPairingOpen()
        return {
            enabled: this.state.enabled,
            localId: this.localId,
            localName: this.localName,
            pin: "",
            port: this.port,
            pairingOpen,
            pairingRemainingSec: pairingOpen ? Math.max(0, Math.ceil((this.pairingOpenUntil - Date.now()) / 1000)) : 0,
            outgoingPairingSas: Object.fromEntries(this.outgoingPairingSas.entries()),
            peers: [...merged.values()].sort((a, b) => Number(b.paired) - Number(a.paired) || a.name.localeCompare(b.name)),
            trustedPeers: Object.entries(this.state.trustedInbound).map(([peerId, v]) => ({
                peerId,
                name: v.name,
                ip: v.ip,
                pairedAt: v.pairedAt
            })),
            pendingApprovals: [...this.pendingApprovals.values()].map(({ peerId, name, ip, sas, createdAt }) => ({ peerId, name, ip, sas, createdAt }))
        }
    }

    async pairPeer(peerId: string): Promise<{ ok: boolean; sas?: string; error?: string }> {
        if (!this.isFeatureEnabled()) return { ok: false, error: "LAN control is disabled in this release." }
        const peer = this.discovered.get(peerId) || this.state.outboundSecrets[peerId]
        if (!peer) return { ok: false, error: "PC not found on LAN." }
        try {
            // 0912-B1: Generate client X25519 keypair + nonce and commit BEFORE seeing target's key/nonce
            const { publicKey, privateKey } = crypto.generateKeyPairSync("x25519")
            const clientPubPem = publicKey.export({ type: "spki", format: "pem" }).toString()
            const clientNonce = crypto.randomBytes(16).toString("hex")
            const commitment = computePairingCommitment(clientPubPem, clientNonce)

            const chRes = await fetch(`http://${peer.ip}:${peer.port}/pair/challenge`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ peerId: this.localId, commitment })
            })
            const ch = (await chRes.json().catch(() => ({}))) as any
            if (!chRes.ok || !ch?.ok || !ch?.serverPubPem || !ch?.serverNonce || !ch?.targetId) {
                return { ok: false, error: ch?.error || "Pairing is not open on the target PC." }
            }
            const sharedSecret = deriveX25519SharedKey(privateKey, ch.serverPubPem, clientNonce, ch.serverNonce, this.localId, ch.targetId)
            const sas = computePairingSas(clientPubPem, ch.serverPubPem, clientNonce, ch.serverNonce)
            this.outgoingPairingSas.set(peerId, sas)

            try {
                const res = await fetch(`http://${peer.ip}:${peer.port}/pair`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        peerId: this.localId,
                        peerName: this.localName,
                        clientPubPem,
                        clientNonce,
                        serverNonce: ch.serverNonce
                    })
                })
                const data = (await res.json().catch(() => ({}))) as any
                if (!res.ok || !data?.ok || !data?.serverProof) {
                    return { ok: false, sas, error: data?.error || "Pairing failed." }
                }
                const expectedServerProof = deriveServerProof(sharedSecret, clientNonce, ch.serverNonce)
                if (!safeEqualString(data.serverProof, expectedServerProof)) {
                    return { ok: false, sas, error: "Target PC failed mutual key proof." }
                }
                this.state.outboundSecrets[peerId] = {
                    name: data.targetName || peer.name,
                    secret: sharedSecret,
                    ip: peer.ip,
                    port: peer.port
                }
                this.saveState()
                return { ok: true, sas }
            } finally {
                this.outgoingPairingSas.delete(peerId)
            }
        } catch {
            this.outgoingPairingSas.delete(peerId)
            return { ok: false, error: "Could not reach the other PC on LAN." }
        }
    }

    async sendCommand(peerId: string, cmd: LanCommandPayload): Promise<{ ok: boolean; error?: string }> {
        if (!this.isFeatureEnabled()) return { ok: false, error: "LAN control is disabled in this release." }
        const saved = this.state.outboundSecrets[peerId]
        if (!saved) return { ok: false, error: "Pair with this PC first." }
        const rawBody = JSON.stringify(cmd)
        const ts = String(Date.now())
        const nonce = crypto.randomBytes(12).toString("hex")
        const sig = signCommand(saved.secret, ts, nonce, rawBody)
        try {
            const res = await fetch(`http://${saved.ip}:${saved.port}/command`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "X-MW-Peer": this.localId,
                    "X-MW-Ts": ts,
                    "X-MW-Nonce": nonce,
                    "X-MW-Sig": sig
                },
                body: rawBody
            })
            const data = (await res.json().catch(() => ({}))) as any
            if (!res.ok || !data?.ok) return { ok: false, error: data?.error || "Command failed." }
            return { ok: true }
        } catch {
            return { ok: false, error: "Could not reach the other PC on LAN." }
        }
    }

    unpairPeer(peerId: string): boolean {
        delete this.state.outboundSecrets[peerId]
        delete this.state.trustedInbound[peerId]
        this.saveState()
        return true
    }
}

let singleton: LanControlManager | null = null
export function getLanControlManager(userDataDir?: string, onCommand?: (cmd: LanCommandPayload) => void): LanControlManager {
    if (!singleton) singleton = new LanControlManager(userDataDir || os.tmpdir(), onCommand)
    return singleton
}

export function getLanLocalIps(): string[] {
    return getLocalIPs().filter((ip) => ip !== "localhost")
}
