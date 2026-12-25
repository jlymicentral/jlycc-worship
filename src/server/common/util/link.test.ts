import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { watchLink } from "./link"

function fakeSocket() {
    const handlers: { [key: string]: (value?: any) => void } = {}
    return {
        connected: true,
        sent: [] as any[],
        on(name: string, run: (value?: any) => void) {
            handlers[name] = run
        },
        emit(name: string, value: any) {
            this.sent.push([name, value])
        },
        fire: (name: string, value?: any) => handlers[name]?.(value)
    }
}

describe("phone link", () => {
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    it("sends only while the computer is being heard, stamped with its last time", () => {
        const socket = fakeSocket()
        const states: boolean[] = []
        const link = watchLink(socket, (online) => states.push(online))

        expect(link.send("REMOTE", { channel: "OUT" })).toBe(false)
        socket.fire("TICK", 555)
        expect(link.send("REMOTE", { channel: "OUT" })).toBe(true)
        expect(socket.sent).toEqual([["REMOTE", { channel: "OUT", seen: 555 }]])

        vi.advanceTimersByTime(7000)
        expect(states.at(-1)).toBe(false)
        expect(link.send("REMOTE", { channel: "OUT" })).toBe(false)
        expect(socket.sent.length).toBe(1)
    })

    it("lets the password through before the first tick, never while disconnected", () => {
        const socket = fakeSocket()
        const link = watchLink(socket, () => {})
        expect(link.send("REMOTE", { channel: "ACCESS" })).toBe(true)
        socket.connected = false
        expect(link.send("REMOTE", { channel: "ACCESS" })).toBe(false)
    })
})
