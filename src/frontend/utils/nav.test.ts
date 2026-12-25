import { get, writable } from "svelte/store"
import { describe, expect, it, vi } from "vitest"

const stores = vi.hoisted(() => ({}) as any)
vi.mock("../stores", () => Object.assign(stores, { activeDrawerTab: writable("shows"), activePage: writable("show"), drawer: writable({ height: 300, stored: null }), focusMode: writable(false), mainView: writable("show") }))

import { activeNavTab, openNavTab } from "./nav"

describe("primary tabs", () => {
    it("Show and Songs fold the library away, Scripture and Media open it full height, Stage is its page", () => {
        openNavTab("songs", 900)
        expect([get(stores.mainView), get(stores.activePage), get(stores.drawer)]).toEqual(["songs", "show", { height: 40, stored: 300 }])
        openNavTab("media", 900)
        expect([get(stores.activeDrawerTab), get(stores.drawer)]).toEqual(["media", { height: 900, stored: 300 }])
        openNavTab("scripture", 900)
        expect(get(stores.activeDrawerTab)).toBe("scripture")
        openNavTab("stage", 900)
        expect(get(stores.activePage)).toBe("stage")
        openNavTab("show", 900)
        expect([get(stores.activePage), get(stores.drawer).height]).toEqual(["show", 40])
    })

    it("marks the tab only on its own page", () => {
        expect(activeNavTab("show", "songs")).toBe("songs")
        expect(activeNavTab("stage", "songs")).toBe("stage")
        expect(activeNavTab("settings", "show")).toBe("")
        expect(activeNavTab("edit", "songs")).toBe("")
    })

    it("keeps the operator's own drawer height through a full-height tab", () => {
        stores.drawer.set({ height: 420, stored: null })
        openNavTab("scripture", 900)
        openNavTab("media", 900)
        openNavTab("show", 900)
        expect(get(stores.drawer)).toEqual({ height: 40, stored: 420 })
    })
})
