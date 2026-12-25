import { get, writable } from "svelte/store"
import { beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({ log: [] as string[], toasts: [] as string[], content: "", confirmed: 0, saveWorks: true }))
const stores = vi.hoisted(() => ({}) as any)
vi.mock("../stores", () => Object.assign(stores, { categories: writable({}), saved: writable(true), shows: writable({}), showsCache: writable({}) }))
vi.mock("../components/helpers/setShow", () => ({ loadShows: async () => {} }))
vi.mock("../IPC/main", () => ({ requestMain: async () => ({ path: "p", content: m.content }), sendMain: () => m.log.push("retired") }))
vi.mock("./common", () => ({ newToast: (t: string) => m.toasts.push(t) }))
vi.mock("./popup", () => ({ confirmCustom: async () => (m.confirmed++, true) }))
vi.mock("./save", () => ({
    save: async () => {
        await new Promise((r) => setTimeout(r, 5))
        m.log.push("saved")
        if (m.saveWorks) stores.saved.set(true)
    }
}))

import { backupOf } from "../show/twoLines"
import { undoSplitLibrary } from "./twoLinesLibrary"

const before: any = { name: "s", slides: {}, layouts: {}, timestamps: {} }
const after: any = { ...before, slides: { v: {} } }

describe("undo of the 2-line split", () => {
    beforeEach(() => {
        Object.assign(m, { log: [], toasts: [], confirmed: 0, saveWorks: true, content: JSON.stringify(backupOf([{ id: "a", before, after }])) })
        stores.showsCache.set({ a: after })
    })

    it("retires the backup only after the shows are saved", async () => {
        await undoSplitLibrary()
        expect(m.log.at(-1)).toBe("retired")
        expect(m.log).toContain("saved")
        expect((get(stores.showsCache) as any).a.slides).toEqual({})
    })

    it("keeps the backup when the save is not confirmed", async () => {
        m.saveWorks = false
        await undoSplitLibrary()
        expect(m.log).not.toContain("retired")
    })

    it("reports a damaged backup", async () => {
        for (const content of ["{oops", '{"a":1}', "[null]"]) {
            m.content = content
            await undoSplitLibrary()
        }
        expect(m.toasts).toHaveLength(3)
        expect(m.log).toEqual([])
    })

    it("ignores a double click", async () => {
        await Promise.all([undoSplitLibrary(), undoSplitLibrary()])
        expect(m.confirmed).toBe(1)
    })
})
