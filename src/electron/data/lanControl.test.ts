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

describe("LanControlManager (LAN PC-to-PC auto-discover & PIN pairing)", () => {
    it("requires PIN on first pair, remembers token across restarts, forwards commands, and blocks when turned off", async () => {
        const dirA = mkTmp()
        const dirB = mkTmp()
        const received: LanCommandPayload[] = []

        const pcA = new LanControlManager(dirA, () => {}, { port: 0, enableBonjour: false, localId: "pc-a", localName: "Booth PC" })
        const pcB = new LanControlManager(dirB, (cmd) => received.push(cmd), { port: 0, enableBonjour: false, localId: "pc-b", localName: "Stage PC" })
        managers.push(pcA, pcB)

        await pcA.start()
        const { port: portB } = await pcB.start()
        pcA.registerManualPeer({ id: "pc-b", name: "Stage PC", ip: "127.0.0.1", port: portB })

        // Unpaired command fails
        const beforePair = await pcA.sendCommand("pc-b", { action: "next_slide" })
        expect(beforePair.ok).toBe(false)

        // Wrong PIN rejected
        const wrongPin = await pcA.pairPeer("pc-b", "000000")
        expect(wrongPin.ok).toBe(false)

        // Correct PIN succeeds and rotates PIN
        const pinB = pcB.getStatus().pin
        const paired = await pcA.pairPeer("pc-b", pinB)
        expect(paired.ok).toBe(true)
        expect(pcB.getStatus().pin).not.toBe(pinB)

        // Commands work after pairing (slides, Bible, song, black, clear)
        expect((await pcA.sendCommand("pc-b", { action: "next_slide" })).ok).toBe(true)
        expect((await pcA.sendCommand("pc-b", { action: "play_bible", reference: "John 3:16" })).ok).toBe(true)
        expect((await pcA.sendCommand("pc-b", { action: "play_song", query: "Goodness of God" })).ok).toBe(true)
        expect((await pcA.sendCommand("pc-b", { action: "black" })).ok).toBe(true)
        expect((await pcA.sendCommand("pc-b", { action: "clear" })).ok).toBe(true)
        expect(received.map((r) => r.action)).toEqual(["next_slide", "play_bible", "play_song", "black", "clear"])

        // Remembered across restarts (new instances reading same dirs)
        await pcA.stop()
        await pcB.stop()
        const pcA2 = new LanControlManager(dirA, () => {}, { port: 0, enableBonjour: false, localId: "pc-a", localName: "Booth PC" })
        const pcB2 = new LanControlManager(dirB, (cmd) => received.push(cmd), { port: 0, enableBonjour: false, localId: "pc-b", localName: "Stage PC" })
        managers.push(pcA2, pcB2)
        await pcA2.start()
        const { port: portB2 } = await pcB2.start()
        pcA2.registerManualPeer({ id: "pc-b", name: "Stage PC", ip: "127.0.0.1", port: portB2 })
        expect((await pcA2.sendCommand("pc-b", { action: "previous_slide" })).ok).toBe(true)
        expect(received[received.length - 1].action).toBe("previous_slide")

        // Off-switch stops server and blocks commands
        await pcB2.setEnabled(false)
        expect((await pcA2.sendCommand("pc-b", { action: "next_slide" })).ok).toBe(false)
    })
})
