import { get } from "svelte/store"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
    if (typeof (globalThis as any).window === "undefined") (globalThis as any).window = { addEventListener: () => {} }
    if (typeof (globalThis as any).document === "undefined") (globalThis as any).document = { activeElement: null }
    if (typeof (globalThis as any).AudioWorkletNode === "undefined") (globalThis as any).AudioWorkletNode = class {}
    if (typeof (globalThis as any).AudioContext === "undefined") (globalThis as any).AudioContext = class {}
})

vi.mock("../../IPC/main", () => ({ sendMain: () => {}, requestMain: async () => null }))
vi.mock("../../utils/language", () => ({ translateText: (t: string) => t }))
vi.mock("../../utils/popup", () => ({ popups: {} }))
vi.mock("../context/menuClick", () => ({ menuClick: () => {} }))
vi.mock("../main/popups/EwExtrasModal.svelte", () => ({ openEwExtrasModal: () => {} }))

// Uses the REAL history() / undo() / redo() and REAL showsCache / activeShow / templates (no history mock)
import { activeShow, redoHistory, shows, showsCache, templates, undoHistory } from "../../stores"
import { history, redo, undo } from "../helpers/history"
import { applySongTheme } from "./songTheme"

function makeSong(name: string, template: string, text: string) {
    return {
        name,
        category: "song",
        settings: { activeLayout: "lay1", template },
        timestamps: { created: 1, modified: 1, used: null },
        meta: {},
        slides: {
            s1: {
                group: "Verse",
                color: null,
                settings: {},
                notes: "",
                items: [{ style: "", lines: [{ align: "", text: [{ value: text, style: "" }] }] }]
            }
        },
        layouts: { lay1: { name: "Default", notes: "", slides: [{ id: "s1" }] } },
        media: {}
    } as any
}

describe("applySongTheme targets the named song, not the open song (install-0930 BLOCKER)", () => {
    beforeEach(() => {
        undoHistory.set([])
        redoHistory.set([])
        templates.set({
            tplA: { name: "Theme A", color: null, category: null, items: [{ style: "color: red;", lines: [{ align: "", text: [{ value: "", style: "font-size: 60px;" }] }] }] } as any,
            tplOrig: { name: "Original", color: null, category: null, items: [{ style: "color: white;", lines: [{ align: "", text: [{ value: "", style: "font-size: 50px;" }] }] }] } as any,
            tplB: { name: "Parentheses", color: null, category: null, items: [{ style: "color: blue;", lines: [{ align: "", text: [{ value: "", style: "font-size: 80px;" }] }] }] } as any
        })
        shows.set({
            songA: { name: "All the Way My Savior Leads Me", category: "song", timestamps: { created: 1, modified: 1, used: null } } as any,
            songB: { name: "ZZ Paste Chat", category: "song", timestamps: { created: 1, modified: 1, used: null } } as any
        })
        showsCache.set({
            songA: makeSong("All the Way My Savior Leads Me", "tplA", "All the way my Savior leads me"),
            songB: makeSong("ZZ Paste Chat", "tplOrig", "Test lyrics for song B")
        })
        // Song A is open on screen
        activeShow.set({ id: "songA", type: "show" })
    })

    it("applies theme to song B while song A is open, and undo/redo revert and reapply on song B only", () => {
        applySongTheme("songB", "tplB")

        expect(get(showsCache).songA.settings.template).toBe("tplA")
        expect(get(showsCache).songB.settings.template).toBe("tplB")

        undo()
        expect(get(showsCache).songA.settings.template).toBe("tplA")
        expect(get(showsCache).songB.settings.template).toBe("tplOrig")

        redo()
        expect(get(showsCache).songA.settings.template).toBe("tplA")
        expect(get(showsCache).songB.settings.template).toBe("tplB")
    })

    it("preserves per-slide transition saves when Transition.svelte passes compound show#... override (qa-0930j HIGH)", () => {
        const value = { type: "fade", duration: 900, easing: "sine" }
        const override = "show#songAlayout#lay1indexes#0transition"
        history({ id: "SHOW_LAYOUT", newData: { key: "transition", data: value, indexes: [0] }, location: { page: "show", override } })

        expect((get(showsCache).songA.layouts.lay1.slides[0] as any).transition).toEqual(value)
        expect((get(showsCache).songB.layouts.lay1.slides[0] as any).transition).toBeUndefined()

        undo()
        expect((get(showsCache).songA.layouts.lay1.slides[0] as any).transition).toBeUndefined()
    })

    it("handleTemplate falls back to activeShow when override is a compound merge key not matching a show id", () => {
        history({ id: "TEMPLATE", newData: { id: "tplB", data: { createItems: true } }, location: { page: "show", override: "show#songAlayout#lay1indexes#0" } })
        expect(get(showsCache).songA.settings.template).toBe("tplB")
        expect(get(showsCache).songB.settings.template).toBe("tplOrig")
    })
})
