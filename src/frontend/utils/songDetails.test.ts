import { get, writable } from "svelte/store"
import { describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({ calls: [] as any[] }))
const stores = vi.hoisted(() => ({}) as any)
vi.mock("../stores", () => Object.assign(stores, { showsCache: writable({}) }))
vi.mock("../components/helpers/history", () => ({ history: (a: any) => m.calls.push(a) }))

import { setSongDetail } from "./songDetails"

describe("song details", () => {
    it("records an undoable change with a real value to go back to", () => {
        stores.showsCache.set({ a: { category: null, meta: {} } })
        setSongDetail("a", "locked", true)
        setSongDetail("a", "category", null)
        expect((get(stores.showsCache) as any).a).toMatchObject({ locked: false, category: "" })
        expect(m.calls).toEqual([
            { id: "UPDATE", oldData: { id: "a" }, newData: { key: "locked", data: true }, location: { page: "show", id: "show_detail" } },
            { id: "UPDATE", oldData: { id: "a" }, newData: { key: "category", data: "" }, location: { page: "show", id: "show_detail" } }
        ])
    })
})
