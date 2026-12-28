import { describe, expect, it } from "vitest"
import { digitReservedForView, resolveSundayShortcut } from "./sundayKeys"

describe("Sunday operation keyboard shortcuts (P1 #1)", () => {
    const base = { isTyping: false, hasPopup: false, mainView: "show", activePage: "show" }

    it("maps L, B, C to live, black, and clear when not typing", () => {
        expect(resolveSundayShortcut({ ...base, key: "l" })).toEqual({ kind: "toggle_live" })
        expect(resolveSundayShortcut({ ...base, key: "b" })).toEqual({ kind: "toggle_black" })
        expect(resolveSundayShortcut({ ...base, key: "c" })).toEqual({ kind: "toggle_clear" })
    })

    it("never fires L, B, C, or digits while typing, with modifiers, or with a popup open", () => {
        for (const key of ["l", "b", "c", "5"]) {
            expect(resolveSundayShortcut({ ...base, mainView: "scripture", key, isTyping: true })).toBeNull()
            expect(resolveSundayShortcut({ ...base, mainView: "scripture", key, hasPopup: true })).toBeNull()
            expect(resolveSundayShortcut({ ...base, mainView: "scripture", key, ctrlKey: true })).toBeNull()
            expect(resolveSundayShortcut({ ...base, mainView: "scripture", key, altKey: true })).toBeNull()
        }
    })

    it("maps digits 1-9 to verse jump on Scripture view and reserves digits on Live Sermon & Scripture", () => {
        expect(resolveSundayShortcut({ ...base, mainView: "scripture", key: "5" })).toEqual({ kind: "jump_verse", verse: 5 })
        expect(resolveSundayShortcut({ ...base, mainView: "show", key: "5" })).toBeNull()
        expect(digitReservedForView("show", "live_sermon")).toBe(true)
        expect(digitReservedForView("show", "scripture")).toBe(true)
        expect(digitReservedForView("show", "show")).toBe(false)
    })
})
