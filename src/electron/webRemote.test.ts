// the PC side against a fake relay: the phone goes through the same door as on the LAN, and only listed commands pass
import { afterAll, describe, expect, it, vi } from "vitest"
import { WebSocketServer, type WebSocket } from "ws"

const { toApp, fromApp } = vi.hoisted(() => ({ toApp: vi.fn(), fromApp: {} as { [id: string]: (e: unknown, msg: unknown) => void } }))
vi.mock("electron", () => ({ ipcMain: { on: (id: string, run: any) => (fromApp[id] = run) } }))
vi.mock("./index", () => ({ toApp: (...args: unknown[]) => toApp(...args) }))
vi.mock("./audio/nowPlaying", () => ({ getNowPlayingMediaPath: () => "" }))
vi.mock("./data/bonjour", () => ({ publishPort: () => {}, unpublishPorts: () => {} }))
vi.mock("./utils/files", () => ({ doesPathExist: () => false }))

import { updateServerData } from "./servers"
import { stopWebRemote, webRemote } from "./webRemote"

const relay = new WebSocketServer({ port: 47599 })
process.env.MW_WEB_RELAY = "http://127.0.0.1:47599"
const got: any[] = []
const wait = (ms = 150) => new Promise((resolve) => setTimeout(resolve, ms))
const commands = () => toApp.mock.calls.map((c) => c[1].channel)

afterAll(() => {
    stopWebRemote()
    relay.close()
})

describe("web access on this computer", () => {
    it("is off until asked, then forwards only allowed commands of a signed in phone", async () => {
        expect(webRemote({ id: "remote" }).on).toBe(false)

        const connected = new Promise<WebSocket>((resolve) => relay.once("connection", resolve))
        const status = webRemote({ id: "remote", on: true, data: { password: "1111" } })
        expect(status.url).toMatch(/\/remote\/remote#[\w-]{22}\.[\w-]{24}$/)
        expect(status.pin).toMatch(/^\d{6}$/)
        const pc = await connected
        pc.on("message", (raw) => got.push(JSON.parse(String(raw))))
        const tap = (channel: string, data: unknown = null) => pc.send(JSON.stringify({ t: "e", id: 1, e: "REMOTE", d: { channel, data, seen: Date.now() } }))
        pc.send(JSON.stringify({ t: "join", id: 1, ua: "iPhone" }))
        await wait()

        tap("API:next_slide")
        tap("ACCESS", "0000")
        tap("API:next_slide")
        await wait()
        expect(commands()).toEqual(["CONNECTION"])

        tap("ACCESS", "1111")
        tap("API:send_rest_command")
        tap("API:next_slide")
        pc.send(JSON.stringify({ t: "e", id: 1, e: "REMOTE", d: { channel: "API:next_slide", seen: Date.now() - 60000 } }))
        await wait()
        expect(commands()).toEqual(["CONNECTION", "ACCESS", "API:next_slide"])

        // the app's answer reaches the signed in phone
        fromApp.REMOTE(null, { channel: "SHOWS", data: {} })
        await wait()
        expect(got.some((m) => m.t === "e" && m.id === 1 && m.d.channel === "SHOWS")).toBe(true)

        // a new password signs web phones out too
        updateServerData({ remote: { password: "2222" } } as any)
        await wait()
        expect(got.at(-1)).toEqual({ t: "kick", id: 1 })
        expect(commands().at(-1)).toBe("DISCONNECT")
    })

    it("tells the relay to end when switched off, and uses new secrets next time", async () => {
        const before = webRemote({ id: "remote" })
        expect(webRemote({ id: "remote", on: false }).on).toBe(false)
        await wait()
        expect(got.at(-1)).toEqual({ t: "end" })
        const after = webRemote({ id: "remote", on: true })
        expect(after.url).not.toBe(before.url)
    })
})

describe("the stage web link", () => {
    it("has no PIN, only views, and is new after off/on", async () => {
        stopWebRemote()
        await wait()
        const connected = new Promise<WebSocket>((resolve) => relay.once("connection", resolve))
        const first = webRemote({ id: "stage", on: true, data: {} })
        expect(first.pin).toBe("")
        const pc = await connected
        const msgs: any[] = []
        pc.on("message", (raw) => msgs.push(JSON.parse(String(raw))))
        await wait()
        expect(msgs[0]).toMatchObject({ t: "open", pin: "" })

        toApp.mockClear()
        pc.send(JSON.stringify({ t: "join", id: 7, ua: "Android" }))
        await wait()
        const tap = (channel: string) => pc.send(JSON.stringify({ t: "e", id: 7, e: "STAGE", d: { channel, data: { id: "x" }, seen: Date.now() } }))
        tap("RUN_ACTION")
        tap("CHAT_SEND")
        tap("LAYOUTS")
        await wait()
        expect(commands()).toContain("LAYOUTS")
        expect(commands()).not.toContain("RUN_ACTION")
        expect(commands()).not.toContain("CHAT_SEND")

        webRemote({ id: "stage", on: false })
        await wait()
        expect(msgs.at(-1)).toEqual({ t: "end" })
        expect(webRemote({ id: "stage", on: true, data: {} }).url).not.toBe(first.url)
    })
})
