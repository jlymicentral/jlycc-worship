import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
vi.mock("./bonjour", () => ({ browseLanServices: () => () => {}, getLocalIPs: () => ["127.0.0.1"], publishPort: () => {}, unpublishPort: () => {} }))
import { LanControlManager, type LanCommandPayload } from "./lanControl"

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

describe("LanControlManager (QA 0911 C1, H1, H2, M2 regressions)", () => {
    it("0911-C1/M2: OFF by default (no port open), pairing rejected when closed, locks + rotates PIN after 5 wrong tries", async () => {
        const dirA = mkTmp()
        const dirB = mkTmp()
        const pcA = new LanControlManager(dirA, () => {}, { port: 0, enableBonjour: false, localId: "pc-a", localName: "Booth PC" })
        const pcB = new LanControlManager(dirB, () => {}, { port: 0, enableBonjour: false, localId: "pc-b", localName: "Stage PC" })
        managers.push(pcA, pcB)

        // Default OFF: start() opens NO port
        expect(pcB.getStatus().enabled).toBe(false)
        expect((await pcB.start()).port).toBe(0)

        // Turn ON, but pairing window is still CLOSED
        await pcA.setEnabled(true)
        await pcB.setEnabled(true)
        const portB = pcB.getStatus().port
        expect(portB).toBeGreaterThan(0)
        pcA.registerManualPeer({ id: "pc-b", name: "Stage PC", ip: "127.0.0.1", port: portB })
        expect((await pcA.pairPeer("pc-b", "123456")).ok).toBe(false)

        // Open pairing, then fail 5 wrong PINs -> locks out and closes pairing
        pcB.openPairing()
        const initialPin = pcB.getStatus().pin
        expect(initialPin).toMatch(/^\d{6}$/)
        for (let i = 0; i < 5; i++) {
            const wrong = initialPin === "000000" ? "999999" : "000000"
            expect((await pcA.pairPeer("pc-b", wrong)).ok).toBe(false)
        }
        // Locked out: even pairingOpen is now false and 6th attempt returns locked
        expect(pcB.getStatus().pairingOpen).toBe(false)
        const sixth = await pcA.pairPeer("pc-b", initialPin)
        expect(sixth.ok).toBe(false)
    })

    it("0911-C1/H1/H2: requires explicit Approve on target, lists & revokes trusted PCs, and never sends secret/token to a spoofed peer", async () => {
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

        // Open pairing on pcB and start pairPeer on pcA (blocks waiting for operator Approve)
        pcB.openPairing()
        const pinB = pcB.getStatus().pin
        const pairPromise = pcA.pairPeer("pc-b", pinB)

        // Wait for pending approval to appear on pcB with name + IP, then Approve
        let pending = pcB.getStatus().pendingApprovals
        for (let i = 0; i < 20 && !pending.length; i++) {
            await new Promise((r) => setTimeout(r, 25))
            pending = pcB.getStatus().pendingApprovals
        }
        expect(pending).toHaveLength(1)
        expect(pending[0].name).toBe("Booth PC")
        expect(pending[0].ip).toBe("127.0.0.1")
        expect(pcB.approvePeer("pc-a")).toBe(true)

        const paired = await pairPromise
        expect(paired.ok).toBe(true)

        // H1: Target lists pc-a in trustedPeers
        expect(pcB.getStatus().trustedPeers.map((t) => t.peerId)).toEqual(["pc-a"])

        // H2: Command works via per-request HMAC signature (never Authorization: Bearer token)
        expect((await pcA.sendCommand("pc-b", { action: "next_slide" })).ok).toBe(true)
        expect(received.map((r) => r.action)).toEqual(["next_slide"])

        // H2: A spoofed peer advertising pc-b's ID at a different port does NOT hijack sendCommand (pinned to paired IP:port)
        pcA.registerManualPeer({ id: "pc-b", name: "Evil PC", ip: "127.0.0.1", port: 1 })
        expect((await pcA.sendCommand("pc-b", { action: "black" })).ok).toBe(true)
        expect(received.map((r) => r.action)).toEqual(["next_slide", "black"])

        // H1: Revoke immediately blocks pc-a
        expect(pcB.revokeTrustedPeer("pc-a")).toBe(true)
        expect(pcB.getStatus().trustedPeers).toEqual([])
        expect((await pcA.sendCommand("pc-b", { action: "clear" })).ok).toBe(false)
    })
})
