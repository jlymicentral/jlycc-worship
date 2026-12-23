import { describe, expect, it, vi } from "vitest"

vi.mock("electron", () => ({ app: { name: "My Worship" } }))
vi.mock("..", () => ({ isMac: false, isProd: true }))
vi.mock("../IPC/main", () => ({ sendToMain: vi.fn() }))

import { template } from "./menuTemplate"

describe("EW8 native menu template (lane 1)", () => {
    it("exposes EW8 top-level menus in order: File, Edit, Live, Profiles, View, Help", () => {
        const menus = template({})
        expect(menus.map((m) => m.label)).toEqual(["File", "Edit", "Live", "Profiles", "View", "Help"])
    })

    it("contains no FreeShow or EasyWorship branding", () => {
        const serialized = JSON.stringify(template({}))
        expect(serialized).not.toMatch(/freeshow|easyworship/i)
    })

    it("includes EW8 Live and Profiles items with unimplemented ones disabled", () => {
        const menus = template({})
        const live = menus.find((m) => m.label === "Live")
        const liveLabels = live.submenu.filter((i: any) => i.label).map((i: any) => i.label)
        expect(liveLabels).toEqual([
            "Go Live",
            "Go Back",
            "Show Logo on Live Output",
            "Black on Live Output",
            "Clear Text on Live Output",
            "Show Live Output"
        ])
        expect(live.submenu.find((i: any) => i.label === "Go Live").enabled).toBe(false)
        expect(typeof live.submenu.find((i: any) => i.label === "Black on Live Output").click).toBe("function")

        const profiles = menus.find((m) => m.label === "Profiles")
        expect(typeof profiles.submenu.find((i: any) => i.label === "Profiles Manager...").click).toBe("function")
    })

    it("omits light theme switcher from View menu (dark-only)", () => {
        const menus = template({})
        const view = menus.find((m) => m.label === "View")
        const serialized = JSON.stringify(view)
        expect(serialized).not.toMatch(/Interface Color|Light/)
    })
})
