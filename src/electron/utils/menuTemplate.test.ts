import { afterEach, describe, expect, it, vi } from "vitest"

const focused = vi.hoisted(() => ({ getFocusedWebContents: vi.fn() }))
vi.mock("electron", () => ({ app: { name: "My Worship" }, webContents: focused }))
const platform = vi.hoisted(() => ({ isMac: false, isProd: true }))
vi.mock("..", () => platform)
vi.mock("../IPC/main", () => ({ sendToMain: vi.fn() }))

import { sendToMain } from "../IPC/main"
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

    it("includes EW8 Live and Profiles items, all wired", () => {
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
        expect(typeof live.submenu.find((i: any) => i.label === "Go Live").click).toBe("function")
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

    const macPaste = () => {
        platform.isMac = true
        const item = template({}).find((m) => m.label === "Edit").submenu.find((i: any) => i.label === "Paste")
        vi.mocked(sendToMain).mockClear()
        return item
    }
    const page = (textFieldFocused: boolean) => ({ paste: vi.fn(), executeJavaScript: vi.fn().mockResolvedValue(textFieldFocused) })
    // every paste that would reach the text: the native one, plus the app action (which inserts into ".edit" fields itself)
    const pastes = (contents: ReturnType<typeof page>) => contents.paste.mock.calls.length + vi.mocked(sendToMain).mock.calls.length

    afterEach(() => {
        platform.isMac = false
        focused.getFocusedWebContents.mockReset()
    })

    it.each([
        ["a click in a text field", true, {}],
        ["a click elsewhere (slides, slide text)", false, {}],
        ["Command+V", true, { triggeredByAccelerator: true }]
    ])("on macOS, %s pastes exactly once", async (_name, inField, event) => {
        const item = macPaste()
        const contents = page(inField)
        expect(item.accelerator).toBe("Command+V")
        await item.click({}, { webContents: contents }, event)
        expect(pastes(contents)).toBe(1)
    })

    it("on macOS, edits the focused view, not the window's own page (song search)", async () => {
        const item = macPaste()
        const toolbar = page(false)
        const view = page(true)
        focused.getFocusedWebContents.mockReturnValue(view)
        await item.click({}, { webContents: toolbar }, {})
        expect(view.paste).toHaveBeenCalledTimes(1)
        expect(toolbar.paste).not.toHaveBeenCalled()
    })

    it("on Windows and Linux a click only runs the app action", async () => {
        const item = template({}).find((m) => m.label === "Edit").submenu.find((i: any) => i.label === "Paste")
        vi.mocked(sendToMain).mockClear()
        const contents = page(true)
        await item.click({}, { webContents: contents }, {})
        expect(item.accelerator).toBeUndefined()
        expect(contents.paste).not.toHaveBeenCalled()
        expect(sendToMain).toHaveBeenCalledTimes(1)
    })
})
