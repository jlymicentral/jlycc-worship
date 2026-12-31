import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { hotkeyOf } from "./hotkey"
import { isAllowed } from "./keymap"
import { resolveSundayShortcut } from "./sundayKeys"

describe("letter and digit shortcuts need a modifier", () => {
    it("ignores bare and shifted keys, Ctrl and AltGr", () => {
        for (const key of ["l", "L", "5", "c", " ", "ArrowRight"]) expect(hotkeyOf({ key }), key).toBe("")
        expect(hotkeyOf({ key: "c", ctrlKey: true })).toBe("")
        expect(hotkeyOf({ key: "e", altKey: true, ctrlKey: true })).toBe("")
        expect(hotkeyOf({ key: "Enter", code: "Enter", altKey: true })).toBe("")
    })

    it("reads Alt presses, also where Option or Shift change the character", () => {
        expect(hotkeyOf({ key: "C", code: "KeyC", altKey: true })).toBe("c")
        expect(hotkeyOf({ key: "ç", code: "KeyC", altKey: true })).toBe("c")
        expect(hotkeyOf({ key: "!", code: "Digit1", altKey: true })).toBe("1")
        expect(hotkeyOf({ key: "ñ", code: "Semicolon", altKey: true })).toBe("ñ")
    })

    it("applies to the Sunday keys and the remap list", () => {
        const base = { isTyping: false, hasPopup: false, mainView: "scripture", activePage: "show" }
        for (const key of ["l", "b", "c", "5"]) expect(resolveSundayShortcut({ ...base, key }), key).toBeNull()
        for (const bare of ["A", "L", "5"]) expect(isAllowed(bare), bare).toBe(false)
    })

    // every handler that gives a letter or digit a meaning goes through hotkeyOf
    it("is what the key handlers use", () => {
        for (const file of ["utils/shortcuts.ts", "components/output/preview/Preview.svelte", "components/drawer/bible/LiveSermonView.svelte", "components/main/popups/Unsaved.svelte", "components/main/popups/SlideShortcut.svelte"]) {
            expect(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"), file).toContain("hotkeyOf(e)")
        }
    })
})
