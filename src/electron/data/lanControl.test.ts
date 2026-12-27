import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
vi.mock("./bonjour", () => ({ browseLanServices: () => () => {}, getLocalIPs: () => ["127.0.0.1"], publishPort: () => {}, unpublishPort: () => {} }))
import { computePairingSas, LAN_MDNS_TYPE, LanControlManager, type LanCommandPayload } from "./lanControl"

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

describe("LanControlManager (QA Round-2 C1, H1, H2, LOW 1/2 attack regressions)", () => {
    it("Round-2 C1: X25519 + 6-digit SAS from BOTH public keys matches on both screens; MITM key swap changes SAS", async () => {
        const dirA = mkTmp()
        const dirB = mkTmp()
        const received: LanCommandPayload[] = []

        const pcA = new LanControlManager(dirA, () => {}, { port: 0, enableBonjour: false, localId: "pc-a", localName: "Booth PC" })
        const pcB = new LanControlManager(dirB, (cmd) => received.push(cmd), { port: 0, enableBonjour: false, localId: "pc-b", localName: "Stage PC", approvalTimeoutMs: 5000 })
        managers.push(pcA, pcB)

        // Default OFF
        expect(pcB.getStatus().enabled).toBe(false)
        expect((await pcB.start()).port).toBe(0)

        await pcA.setEnabled(true)
        await pcB.setEnabled(true)
        const portB = pcB.getStatus().port
        pcA.registerManualPeer({ id: "pc-b", name: "Stage PC", ip: "127.0.0.1", port: portB })

        // Pairing closed -> rejected
        expect((await pcA.pairPeer("pc-b")).ok).toBe(false)

        // Open pairing -> X25519 exchange + matching 6-digit SAS on both screens
        pcB.openPairing()
        const pairPromise = pcA.pairPeer("pc-b")

        let pending = pcB.getStatus().pendingApprovals
        for (let i = 0; i < 20 && !pending.length; i++) {
            await new Promise((r) => setTimeout(r, 25))
            pending = pcB.getStatus().pendingApprovals
        }
        expect(pending).toHaveLength(1)
        const targetSas = pending[0].sas
        const clientSas = pcA.getStatus().outgoingPairingSas["pc-b"]
        expect(targetSas).toMatch(/^\d{6}$/)
        expect(clientSas).toBe(targetSas)

        // MITM swapping a public key produces a different SAS (caught visually before Approve)
        const mitmPub = crypto.generateKeyPairSync("x25519").publicKey.export({ type: "spki", format: "pem" }).toString()
        const realPub1 = crypto.generateKeyPairSync("x25519").publicKey.export({ type: "spki", format: "pem" }).toString()
        const realPub2 = crypto.generateKeyPairSync("x25519").publicKey.export({ type: "spki", format: "pem" }).toString()
        expect(computePairingSas(realPub1, realPub2, "n1", "n2")).not.toBe(computePairingSas(mitmPub, realPub2, "n1", "n2"))

        // Approve on target -> pairing succeeds
        expect(pcB.approvePeer("pc-a")).toBe(true)
        const res = await pairPromise
        expect(res.ok).toBe(true)
        expect(res.sas).toBe(targetSas)
        expect(pcB.getStatus().trustedPeers.map((t) => t.peerId)).toEqual(["pc-a"])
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

        // Read the derived shared secret from pcA's persisted file to craft exact replay attacks
        const savedA = JSON.parse(fs.readFileSync(path.join(dirA, "lan-control.json"), "utf8"))
        const secret: string = savedA.outboundSecrets["pc-b"].secret
        const rawBody = JSON.stringify({ action: "next_slide" })
        const ts = String(Date.now() + 29_000) // 29s fast clock
        const nonce = "replay-test-nonce-1"
        const sig = crypto.createHmac("sha256", secret).update(`cmd:${ts}:${nonce}:${rawBody}`).digest("hex")
        const headers = {
            "Content-Type": "application/json",
            "X-MW-Peer": "pc-a",
            "X-MW-Ts": ts,
            "X-MW-Nonce": nonce,
            "X-MW-Sig": sig
        }

        // Attack 1: 20 concurrent identical signed requests -> EXACTLY 1 accepted, 19 rejected
        const results = await Promise.all(
            Array.from({ length: 20 }, () => fetch(`http://127.0.0.1:${portB}/command`, { method: "POST", headers, body: rawBody }).then((r) => r.status))
        )
        expect(results.filter((s) => s === 200)).toHaveLength(1)
        expect(results.filter((s) => s === 401)).toHaveLength(19)
        expect(received).toHaveLength(1)

        // Attack 2: LOW 2 (+60s clock skew with fresh nonce) succeeds, then replay fails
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
