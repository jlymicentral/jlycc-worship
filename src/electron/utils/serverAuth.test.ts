import { describe, expect, it } from "vitest"
import { createGate, STALE_MS } from "./serverAuth"

const setup = () => {
    let time = 1_000_000
    const gate = createGate(() => time)
    const socket = { ip: "10.0.0.9", authed: false }
    const send = (id: "CONTROLLER" | "REMOTE", msg: any, secret: string, who = socket) => gate(id, msg, who, secret)
    return { send, socket, pass: (ms: number) => (time += ms), now: () => time }
}

describe("web page gate", () => {
    it("drops everything on the preacher page until the PIN is right", () => {
        const { send, socket, now } = setup()
        const next = { channel: "ACTION", data: { id: "next" }, seen: now() }
        expect(send("CONTROLLER", next, "123456").forward).toBe(false)
        expect(send("CONTROLLER", { channel: "GET_OUTPUT_ID" }, "123456").forward).toBe(false)
        expect(send("CONTROLLER", { channel: "PIN", data: "000000" }, "123456").reply?.data).toEqual({ key: "wrongPass" })
        expect(socket.authed).toBe(false)
        expect(send("CONTROLLER", { channel: "PIN", data: "123456" }, "123456").reply?.channel).toBe("PIN_OK")
        expect(socket.authed).toBe(true)
        expect(send("CONTROLLER", next, "123456").forward).toBe(true)
    })

    it("stays shut when no PIN is set", () => {
        const { send, socket } = setup()
        expect(send("CONTROLLER", { channel: "PIN", data: "" }, "").reply?.channel).toBe("ERROR")
        expect(socket.authed).toBe(false)
    })

    it("locks an address out after 5 wrong tries, on both pages, then lets it back", () => {
        for (const [id, channel] of [["CONTROLLER", "PIN"], ["REMOTE", "ACCESS"]] as const) {
            const { send, socket, pass } = setup()
            for (let i = 0; i < 5; i++) send(id, { channel, data: "1" }, "9999")
            expect(send(id, { channel, data: "9999" }, "9999").reply?.data).toEqual({ key: "locked" })
            // a new socket from the same address is still locked
            expect(send(id, { channel, data: "9999" }, "9999", { ip: socket.ip, authed: false }).reply?.data).toEqual({ key: "locked" })
            pass(61_000)
            send(id, { channel, data: "9999" }, "9999")
            expect(socket.authed).toBe(true)
        }
    })

    it("drops taps that arrive late (saved up while Wi-Fi was down)", () => {
        const { send, socket, pass, now } = setup()
        socket.authed = true
        const seen = now()
        pass(STALE_MS + 1)
        expect(send("CONTROLLER", { channel: "ACTION", data: { id: "next" }, seen }, "1").forward).toBe(false)
        expect(send("REMOTE", { channel: "OUT", data: 2, seen }, "1").forward).toBe(false)
        expect(send("REMOTE", { channel: "OUT", data: 2 }, "1").forward).toBe(false)
        expect(send("REMOTE", { channel: "OUT", data: 2, seen: now() }, "1").forward).toBe(true)
    })

    it("has no drawing on the preacher page", () => {
        const { send, socket, now } = setup()
        socket.authed = true
        for (const msg of [{ channel: "FOCUS", data: {} }, { channel: "OUTPUT_FRAME", data: {} }, { channel: "ACTION", data: { id: "clear_painting" } }]) expect(send("CONTROLLER", { ...msg, seen: now() }, "1").forward).toBe(false)
    })

    it("lets a remote with no password straight in", () => {
        const { send, socket, now } = setup()
        expect(send("REMOTE", { channel: "PASSWORD" }, "").forward).toBe(true)
        expect(send("REMOTE", { channel: "OUT", seen: now() }, "", socket).forward).toBe(true)
    })
})
