import crypto from "node:crypto"
import fs from "node:fs"
import net from "node:net"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
const publishPortMock = vi.fn()
const browseLanServicesMock = vi.fn(() => () => {})
const unpublishPortMock = vi.fn()
vi.mock("./bonjour", () => ({
    browseLanServices: (...args: any[]) => browseLanServicesMock(...args),
    getLocalIPs: () => ["127.0.0.1"],
    publishPort: (...args: any[]) => publishPortMock(...args),
    unpublishPort: (...args: any[]) => unpublishPortMock(...args)
}))
import { LAN_CONTROL_FEATURE_ENABLED } from "../../types/featureFlags"
import { computePairingCommitment, computePairingSas, DEFAULT_LAN_CONTROL_PORT, LAN_MDNS_TYPE, LanControlManager, MAX_PENDING_APPROVALS, type LanCommandPayload } from "./lanControl"

const dirs: string[] = []
const managers: LanControlManager[] = []

function mkTmp() {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "mw-lanctl-"))
    dirs.push(d)
    return d
}

afterEach(async () => {
    while (managers.length) await managers.pop()!.stop()
    while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true })
})

describe("LanControlManager (0.9.12 B1 commit-before-reveal, nonce-grinding, duplicate peerId, pending cap)", () => {
    it("0912-B1: flag is ON; real nonce-grinding SAS forgery is rejected (400) and duplicate peerId is refused (409) without replacing pending card", async () => {
        expect(LAN_CONTROL_FEATURE_ENABLED).toBe(true)

        const dirA = mkTmp()
        const dirB = mkTmp()
        const received: LanCommandPayload[] = []

        const pcA = new LanControlManager(dirA, () => {}, { port: 0, enableBonjour: false, localId: "pc-a", localName: "Booth PC" })
        const pcB = new LanControlManager(dirB, (cmd) => received.push(cmd), { port: 0, enableBonjour: false, localId: "pc-b", localName: "Stage PC", approvalTimeoutMs: 15_000 })
        managers.push(pcA, pcB)

        await pcA.setEnabled(true)
        await pcB.setEnabled(true)
        const portB = pcB.getStatus().port
        pcA.registerManualPeer({ id: "pc-b", name: "Stage PC", ip: "127.0.0.1", port: portB })
        pcB.openPairing()

        // Pre-fetch a challenge for peerId "pc-a" BEFORE victim starts (tests race on POST /pair duplicate guard)
        const preKeys = crypto.generateKeyPairSync("x25519")
        const prePub = preKeys.publicKey.export({ type: "spki", format: "pem" }).toString()
        const preNonce = "pre-fetched-nonce"
        const preChRes = await fetch(`http://127.0.0.1:${portB}/pair/challenge`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ peerId: "pc-a", commitment: computePairingCommitment(prePub, preNonce) })
        })
        expect(preChRes.status).toBe(200)
        const preCh = (await preChRes.json()) as any

        // Victim pcA starts legitimate pairing -> pending card appears with victimSas
        const pairPromise = pcA.pairPeer("pc-b")
        let pending = pcB.getStatus().pendingApprovals
        for (let i = 0; i < 30 && !pending.length; i++) {
            await new Promise((r) => setTimeout(r, 20))
            pending = pcB.getStatus().pendingApprovals
        }
        expect(pending).toHaveLength(1)
        const victimSas = pending[0].sas
        expect(victimSas).toMatch(/^\d{6}$/)

        // Attack 1 (B1 duplicate peerId):
        // (a) New /pair/challenge for already-pending peerId "pc-a" -> 409
        const dupChRes = await fetch(`http://127.0.0.1:${portB}/pair/challenge`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ peerId: "pc-a", commitment: computePairingCommitment(prePub, "other-nonce") })
        })
        expect(dupChRes.status).toBe(409)

        // (b) Even using the pre-fetched challenge on POST /pair for already-pending peerId "pc-a" -> 409, card untouched!
        const dupPairRes = await fetch(`http://127.0.0.1:${portB}/pair`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ peerId: "pc-a", peerName: "Evil Clone", clientPubPem: prePub, clientNonce: preNonce, serverNonce: preCh.serverNonce })
        })
        expect(dupPairRes.status).toBe(409)
        expect(pcB.getStatus().pendingApprovals).toHaveLength(1)
        expect(pcB.getStatus().pendingApprovals[0].sas).toBe(victimSas)
        expect(pcB.getStatus().pendingApprovals[0].name).toBe("Booth PC")

        // Attack 2 (B1 real nonce-grinding SAS forgery):
        // Attacker commits to initialNonce, gets serverPubPem/serverNonce, then grinds clientNonce to collide with victimSas
        const atkKeys = crypto.generateKeyPairSync("x25519")
        const atkPub = atkKeys.publicKey.export({ type: "spki", format: "pem" }).toString()
        const initialNonce = "initial-nonce-0"
        const atkChRes = await fetch(`http://127.0.0.1:${portB}/pair/challenge`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ peerId: "attacker-pc", commitment: computePairingCommitment(atkPub, initialNonce) })
        })
        expect(atkChRes.status).toBe(200)
        const atkCh = (await atkChRes.json()) as any

        // Actually grind clientNonce until computePairingSas matches victimSas (proves attack is real)
        let groundNonce = ""
        for (let i = 0; i < 10_000_000; i++) {
            const candidate = `g${i}`
            if (computePairingSas(atkPub, atkCh.serverPubPem, candidate, atkCh.serverNonce) === victimSas) {
                groundNonce = candidate
                break
            }
        }
        expect(groundNonce).not.toBe("")
        expect(computePairingSas(atkPub, atkCh.serverPubPem, groundNonce, atkCh.serverNonce)).toBe(victimSas)

        // Submit the ground nonce to POST /pair -> MUST be rejected (400 commitment mismatch)
        const atkPairRes = await fetch(`http://127.0.0.1:${portB}/pair`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                peerId: "attacker-pc",
                peerName: "Booth PC",
                clientPubPem: atkPub,
                clientNonce: groundNonce,
                serverNonce: atkCh.serverNonce
            })
        })
        expect(atkPairRes.status).toBe(400)
        // Only the legitimate victim remains pending
        expect(pcB.getStatus().pendingApprovals.map((p) => p.peerId)).toEqual(["pc-a"])

        // Approve legitimate victim -> succeeds
        expect(pcB.approvePeer("pc-a")).toBe(true)
        const res = await pairPromise
        expect(res.ok).toBe(true)
        expect(res.sas).toBe(victimSas)
    }, 20_000)

    it("0912-B1 pending cap: caps pending pairing approvals at MAX_PENDING_APPROVALS (429 beyond cap)", async () => {
        const dirC = mkTmp()
        const pcC = new LanControlManager(dirC, () => {}, { port: 0, enableBonjour: false, localId: "pc-c", localName: "Target C", approvalTimeoutMs: 10_000 })
        managers.push(pcC)
        await pcC.setEnabled(true)
        const portC = pcC.getStatus().port
        pcC.openPairing()

        const pendingFetches: Promise<Response>[] = []
        for (let i = 0; i < MAX_PENDING_APPROVALS; i++) {
            const pid = `peer-${i}`
            const kp = crypto.generateKeyPairSync("x25519")
            const pub = kp.publicKey.export({ type: "spki", format: "pem" }).toString()
            const nonce = `n-${i}`
            const chRes = await fetch(`http://127.0.0.1:${portC}/pair/challenge`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ peerId: pid, commitment: computePairingCommitment(pub, nonce) })
            })
            expect(chRes.status).toBe(200)
            const ch = (await chRes.json()) as any
            pendingFetches.push(
                fetch(`http://127.0.0.1:${portC}/pair`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ peerId: pid, peerName: `PC ${i}`, clientPubPem: pub, clientNonce: nonce, serverNonce: ch.serverNonce })
                })
            )
        }

        // Wait until all MAX_PENDING_APPROVALS are queued
        for (let i = 0; i < 40 && pcC.getStatus().pendingApprovals.length < MAX_PENDING_APPROVALS; i++) {
            await new Promise((r) => setTimeout(r, 20))
        }
        expect(pcC.getStatus().pendingApprovals).toHaveLength(MAX_PENDING_APPROVALS)

        // Next request beyond cap -> rejected with 429
        const extraPub = crypto.generateKeyPairSync("x25519").publicKey.export({ type: "spki", format: "pem" }).toString()
        const overflowCh = await fetch(`http://127.0.0.1:${portC}/pair/challenge`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ peerId: "peer-overflow", commitment: computePairingCommitment(extraPub, "n-over") })
        })
        expect(overflowCh.status).toBe(429)
        expect(pcC.getStatus().pendingApprovals).toHaveLength(MAX_PENDING_APPROVALS)

        pcC.closePairing()
        await Promise.all(pendingFetches)
    })

    it("Kill-switch: featureEnabled=false keeps port 5519 closed even when lan-control.json has enabled:true", async () => {
        publishPortMock.mockClear()
        browseLanServicesMock.mockClear()

        const dir = mkTmp()
        fs.writeFileSync(path.join(dir, "lan-control.json"), JSON.stringify({ enabled: true, trustedInbound: {}, outboundSecrets: {} }))

        const mgr = new LanControlManager(dir, () => {}, { port: DEFAULT_LAN_CONTROL_PORT, enableBonjour: true, localId: "pc-off", localName: "Off PC", featureEnabled: false })
        managers.push(mgr)

        expect((await mgr.start()).port).toBe(0)
        expect((await mgr.setEnabled(true)).port).toBe(0)
        expect(publishPortMock).not.toHaveBeenCalled()
        expect(browseLanServicesMock).not.toHaveBeenCalled()

        const connectErr = await new Promise<string>((resolve) => {
            const sock = net.createConnection({ host: "127.0.0.1", port: DEFAULT_LAN_CONTROL_PORT })
            sock.once("connect", () => {
                sock.destroy()
                resolve("OPEN")
            })
            sock.once("error", (err: NodeJS.ErrnoException) => resolve(err.code || err.message))
        })
        expect(connectErr).toBe("ECONNREFUSED")
    })

    it("Round-2 H1 & LOW 2: 20 concurrent identical signed requests execute ONCE (atomic nonce reservation); fast-clock (+29s) replay rejected; +60s clock skew works", async () => {
        const dirA = mkTmp()
        const dirB = mkTmp()
        const received: LanCommandPayload[] = []

        const pcA = new LanControlManager(dirA, () => {}, { port: 0, enableBonjour: false, localId: "pc-a", localName: "Booth PC" })
        const pcB = new LanControlManager(dirB, (cmd) => received.push(cmd), { port: 0, enableBonjour: false, localId: "pc-b", localName: "Stage PC", approvalTimeoutMs: 5000 })
        managers.push(pcA, pcB)

        await pcA.setEnabled(true)
        await pcB.setEnabled(true)
        const portB = pcB.getStatus().port
        pcA.registerManualPeer({ id: "pc-b", name: "Stage PC", ip: "127.0.0.1", port: portB })
        pcB.openPairing()
        const p = pcA.pairPeer("pc-b")
        for (let i = 0; i < 20 && !pcB.getStatus().pendingApprovals.length; i++) await new Promise((r) => setTimeout(r, 20))
        pcB.approvePeer("pc-a")
        expect((await p).ok).toBe(true)

        const savedA = JSON.parse(fs.readFileSync(path.join(dirA, "lan-control.json"), "utf8"))
        const secret: string = savedA.outboundSecrets["pc-b"].secret
        const rawBody = JSON.stringify({ action: "next_slide" })
        const ts = String(Date.now() + 29_000)
        const nonce = "replay-test-nonce-1"
        const sig = crypto.createHmac("sha256", secret).update(`cmd:${ts}:${nonce}:${rawBody}`).digest("hex")
        const headers = {
            "Content-Type": "application/json",
            "X-MW-Peer": "pc-a",
            "X-MW-Ts": ts,
            "X-MW-Nonce": nonce,
            "X-MW-Sig": sig
        }

        const results = await Promise.all(
            Array.from({ length: 20 }, () => fetch(`http://127.0.0.1:${portB}/command`, { method: "POST", headers, body: rawBody }).then((r) => r.status))
        )
        expect(results.filter((s) => s === 200)).toHaveLength(1)
        expect(results.filter((s) => s === 401)).toHaveLength(19)
        expect(received).toHaveLength(1)

        const ts60 = String(Date.now() + 60_000)
        const nonce2 = "skew-60s-nonce"
        const sig2 = crypto.createHmac("sha256", secret).update(`cmd:${ts60}:${nonce2}:${rawBody}`).digest("hex")
        const h2 = { ...headers, "X-MW-Ts": ts60, "X-MW-Nonce": nonce2, "X-MW-Sig": sig2 }
        expect((await fetch(`http://127.0.0.1:${portB}/command`, { method: "POST", headers: h2, body: rawBody })).status).toBe(200)
        expect((await fetch(`http://127.0.0.1:${portB}/command`, { method: "POST", headers: h2, body: rawBody })).status).toBe(401)
    })

    it("Round-2 H2: LAN control advertises its own dedicated mDNS service type separate from web servers", () => {
        expect(LAN_MDNS_TYPE).toBe("myworship-lan")
        expect(LAN_MDNS_TYPE).not.toBe("myworship")
    })
})
