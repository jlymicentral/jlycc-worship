// LAN PC-to-PC My Worship control: auto-discovers other My Worship PCs via Bonjour/mDNS,
// pairs once with a 6-digit PIN on the target PC (remembered via SHA-256 token hash),
// and sends slide/song/Bible/black/clear commands over LAN HTTP. Never hooks OS mouse/keyboard.

import crypto from "node:crypto"
import http from "node:http"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { browseLanServices, getLocalIPs, publishPort, unpublishPort } from "./bonjour"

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

export interface LanControlStatus {
    enabled: boolean
    localId: string
    localName: string
    pin: string
    port: number
    peers: LanPeer[]
}

interface StoredState {
    enabled: boolean
    // Tokens we trust for INCOMING commands from remote peers (stored as SHA-256 hashes only)
    trustedInboundHashes: Record<string, { name: string; hash: string }>
    // Tokens we hold for OUTGOING commands to remote peers we already paired with
    outboundTokens: Record<string, { name: string; token: string; ip: string; port: number }>
}

const ALLOWED_ACTIONS = new Set<LanCommandAction>(["next_slide", "previous_slide", "black", "clear", "play_song", "play_bible"])
export const DEFAULT_LAN_CONTROL_PORT = 5519

export function hashLanToken(raw: string): string {
    return crypto.createHash("sha256").update(String(raw || "")).digest("hex")
}

export function safeEqualString(a: string, b: string): boolean {
    const ba = Buffer.from(String(a || ""), "utf8")
    const bb = Buffer.from(String(b || ""), "utf8")
    if (!ba.length || ba.length !== bb.length) return false
    return crypto.timingSafeEqual(ba, bb)
}

export function generatePin(): string {
    return String(crypto.randomInt(100000, 1000000))
}

function readJsonBody(req: http.IncomingMessage, maxBytes = 16384): Promise<any> {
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
        req.on("end", () => {
            try {
                resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"))
            } catch {
                reject(new Error("Invalid JSON"))
            }
        })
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
    private pin = generatePin()
    private localId = crypto.createHash("sha256").update(`${os.hostname()}-${process.platform}`).digest("hex").slice(0, 12)
    private localName = os.hostname() || "My Worship PC"
    private discovered = new Map<string, { id: string; name: string; ip: string; port: number; lastSeen: number }>()
    private state: StoredState

    constructor(
        private dir: string,
        private onCommand: (cmd: LanCommandPayload) => void = () => {},
        private options: { port?: number; enableBonjour?: boolean; localName?: string; localId?: string } = {}
    ) {
        if (options.localName) this.localName = options.localName
        if (options.localId) this.localId = options.localId
        this.state = this.loadState()
    }

    private filePath() {
        return path.join(this.dir, "lan-control.json")
    }

    private loadState(): StoredState {
        try {
            const raw = JSON.parse(fs.readFileSync(this.filePath(), "utf8"))
            return {
                enabled: raw.enabled !== false,
                trustedInboundHashes: raw.trustedInboundHashes && typeof raw.trustedInboundHashes === "object" ? raw.trustedInboundHashes : {},
                outboundTokens: raw.outboundTokens && typeof raw.outboundTokens === "object" ? raw.outboundTokens : {}
            }
        } catch {
            return { enabled: true, trustedInboundHashes: {}, outboundTokens: {} }
        }
    }

    private saveState() {
        try {
            fs.mkdirSync(this.dir, { recursive: true })
            fs.writeFileSync(this.filePath(), JSON.stringify(this.state))
        } catch {}
    }

    async start(): Promise<{ port: number }> {
        if (!this.state.enabled) return { port: 0 }
        if (this.server) return { port: this.port }

        const listenPort = this.options.port !== undefined ? this.options.port : DEFAULT_LAN_CONTROL_PORT
        await new Promise<void>((resolve, reject) => {
            const srv = http.createServer((req, res) => void this.handleRequest(req, res))
            srv.once("error", (err: any) => {
                // If default port 5519 is busy, fall back to an ephemeral port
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
            publishPort(`lanctl-${this.localId}`, this.port, { hostName: this.localName, peerId: this.localId })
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
            })
        }

        return { port: this.port }
    }

    async stop(): Promise<void> {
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
        this.state.enabled = Boolean(enabled)
        this.saveState()
        if (this.state.enabled) await this.start()
        else await this.stop()
        return this.getStatus()
    }

    private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse) {
        if (!this.state.enabled) {
            sendJson(res, 403, { ok: false, error: "LAN control is off on this PC." })
            return
        }
        const method = String(req.method || "GET").toUpperCase()
        const pathname = (req.url || "/").split("?")[0]

        if (method === "GET" && pathname === "/health") {
            sendJson(res, 200, { ok: true, id: this.localId, name: this.localName })
            return
        }

        if (method === "POST" && pathname === "/pair") {
            try {
                const body = await readJsonBody(req)
                const pin = String(body?.pin || "").trim()
                const peerId = String(body?.peerId || "").trim().slice(0, 64)
                const peerName = String(body?.peerName || "My Worship PC").trim().slice(0, 80)
                if (!peerId || !safeEqualString(pin, this.pin)) {
                    sendJson(res, 401, { ok: false, error: "Wrong PIN." })
                    return
                }
                const token = crypto.randomBytes(24).toString("base64url")
                this.state.trustedInboundHashes[peerId] = { name: peerName, hash: hashLanToken(token) }
                this.saveState()
                this.pin = generatePin() // rotate PIN after each successful pairing
                sendJson(res, 200, { ok: true, token, targetId: this.localId, targetName: this.localName })
            } catch {
                sendJson(res, 400, { ok: false, error: "Bad pair request." })
            }
            return
        }

        if (method === "POST" && pathname === "/command") {
            const auth = String(req.headers.authorization || "")
            const rawToken = auth.startsWith("Bearer ") ? auth.slice(7).trim() : ""
            const tokenHash = rawToken ? hashLanToken(rawToken) : ""
            const trusted = Object.values(this.state.trustedInboundHashes).some((entry) => safeEqualString(entry.hash, tokenHash))
            if (!trusted) {
                sendJson(res, 401, { ok: false, error: "Not paired. Enter the PIN on the target PC first." })
                return
            }
            try {
                const body = await readJsonBody(req)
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
        const merged = new Map<string, LanPeer>()
        for (const [id, saved] of Object.entries(this.state.outboundTokens)) {
            merged.set(id, { id, name: saved.name, ip: saved.ip, port: saved.port, paired: true, lastSeen: 0 })
        }
        for (const [id, d] of this.discovered.entries()) {
            const paired = Boolean(this.state.outboundTokens[id])
            merged.set(id, { id, name: d.name, ip: d.ip, port: d.port, paired, lastSeen: d.lastSeen })
        }
        return {
            enabled: this.state.enabled,
            localId: this.localId,
            localName: this.localName,
            pin: this.pin,
            port: this.port,
            peers: [...merged.values()].sort((a, b) => Number(b.paired) - Number(a.paired) || a.name.localeCompare(b.name))
        }
    }

    async pairPeer(peerId: string, pin: string): Promise<{ ok: boolean; error?: string }> {
        const peer = this.discovered.get(peerId) || this.state.outboundTokens[peerId]
        if (!peer) return { ok: false, error: "PC not found on LAN." }
        try {
            const res = await fetch(`http://${peer.ip}:${peer.port}/pair`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ pin: String(pin || "").trim(), peerId: this.localId, peerName: this.localName })
            })
            const data = (await res.json().catch(() => ({}))) as any
            if (!res.ok || !data?.ok || !data?.token) {
                return { ok: false, error: data?.error || "Pairing failed." }
            }
            this.state.outboundTokens[peerId] = {
                name: data.targetName || peer.name,
                token: data.token,
                ip: peer.ip,
                port: peer.port
            }
            this.saveState()
            return { ok: true }
        } catch {
            return { ok: false, error: "Could not reach the other PC on LAN." }
        }
    }

    async sendCommand(peerId: string, cmd: LanCommandPayload): Promise<{ ok: boolean; error?: string }> {
        const saved = this.state.outboundTokens[peerId]
        if (!saved) return { ok: false, error: "Pair with this PC first." }
        const live = this.discovered.get(peerId)
        const ip = live?.ip || saved.ip
        const port = live?.port || saved.port
        try {
            const res = await fetch(`http://${ip}:${port}/command`, {
                method: "POST",
                headers: { "Content-Type": "application/json", Authorization: `Bearer ${saved.token}` },
                body: JSON.stringify(cmd)
            })
            const data = (await res.json().catch(() => ({}))) as any
            if (!res.ok || !data?.ok) return { ok: false, error: data?.error || "Command failed." }
            return { ok: true }
        } catch {
            return { ok: false, error: "Could not reach the other PC on LAN." }
        }
    }

    unpairPeer(peerId: string): boolean {
        delete this.state.outboundTokens[peerId]
        delete this.state.trustedInboundHashes[peerId]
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
