import { beforeEach, describe, expect, it, vi } from "vitest"
import { get } from "svelte/store"

const calls: string[] = []
let canStep = true
vi.mock("../components/helpers/OutputHelper", () => ({ OutputHelper: { stepWithinShow: (_id: string, next: boolean) => (canStep ? (calls.push(next ? "next" : "previous"), true) : false) } }))
vi.mock("../components/helpers/output", () => ({ getAllActiveOutputIds: () => ["main"] }))
vi.mock("../components/output/clear", () => ({ clearSlide: () => calls.push("clear") }))
vi.mock("../components/drawer/bible/bibleFast", () => ({ bibleFastStepLive: async (_s: any, direction: number) => (calls.push(`verse ${direction}`), true) }))
vi.mock("../IPC/main", () => ({ sendMain: () => {} }))
vi.mock("../stores", async () => {
    const { writable } = await import("svelte/store")
    return { outputs: writable({}), outLocked: writable(false), serverData: writable({}), disabledServers: writable({ controller: true }), showsCache: writable({ sermon: { name: "Sermon" } }) }
})

import { disabledServers, outputs, serverData } from "../stores"
import { handOver, initPreacher, preacherAction, preacherHeld, revoke } from "./preacher"

const live = (slide: any) => outputs.set({ main: { out: { slide } } } as any)
const verse = (chapter: number, number = 16) => ({ id: "temp", scripture: { id: "kjv", reference: { book: 43, chapters: [chapter], verses: [[number]] } } })

describe("preacher view", () => {
    beforeEach(() => {
        calls.length = 0
        canStep = true
        revoke()
    })

    it("does nothing until the operator hands over", async () => {
        live({ id: "sermon", index: 0 })
        expect(await preacherAction("next")).toContain("hand over")
        expect(calls).toEqual([])
    })

    it("moves only the handed over show", async () => {
        live({ id: "sermon", index: 0 })
        handOver()
        expect(await preacherAction("next")).toBe("")
        live({ id: "song", index: 0 })
        expect(await preacherAction("next")).toContain("something else")
        expect(await preacherAction("clear")).toContain("something else")
        expect(calls).toEqual(["next"])
    })

    it("does nothing after Clear and at the last slide, and says why", async () => {
        live({ id: "sermon", index: 3 })
        handOver()
        canStep = false
        expect(await preacherAction("next")).toContain("last slide")
        expect(await preacherAction("previous")).toContain("first slide")
        live(undefined)
        expect(await preacherAction("next")).toContain("cleared")
        expect(calls).toEqual([])
    })

    it("steps a live verse, within its chapter only", async () => {
        live(verse(3))
        handOver()
        expect(await preacherAction("next")).toBe("")
        expect(await preacherAction("previous")).toBe("")
        live(verse(4))
        expect(await preacherAction("next")).toContain("something else")
        expect(calls).toEqual(["verse 1", "verse -1"])
    })

    it("has a PIN, and hands over what is live when the operator switches it on", () => {
        initPreacher()
        expect((get(serverData) as any).controller.pin).toMatch(/^\d{6}$/)
        live({ id: "sermon", index: 0 })
        disabledServers.set({ controller: false })
        expect(get(preacherHeld)?.name).toBe("Sermon")
        disabledServers.set({ controller: true })
        expect(get(preacherHeld)).toBeNull()
    })
})
