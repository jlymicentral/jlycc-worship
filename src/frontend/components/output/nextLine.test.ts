import { describe, expect, it } from "vitest"
import { pickNextLine } from "./nextLine"

const slide = (...lines: string[]) => ({ items: [{ lines: lines.map((value) => ({ text: [{ value }] })) }] }) as any
const slides = { v: slide("Verse one", "verse two"), c: slide("", "Chorus line"), x: slide("Skipped"), blank: slide("") }
// layout order: verse, disabled slide, chorus, verse again, blank
const layout = [{ id: "v" }, { id: "x", data: { disabled: true } }, { id: "c" }, { id: "v" }, { id: "blank" }] as any
const next = (index: number, extra = {}) => pickNextLine({ layout, index, slides, ...extra })

describe("pickNextLine", () => {
    it("follows the layout order and skips disabled slides", () => {
        expect(next(0)).toBe("Chorus line")
        expect(next(2)).toBe("Verse one")
    })

    it("shows nothing before a blank slide, on a blank slide, on the last slide or off the layout", () => {
        expect(next(3)).toBe("")
        expect(next(4)).toBe("")
        expect(pickNextLine({ layout: layout.slice(0, 1), index: 0, slides })).toBe("")
        expect(next(-1)).toBe("")
    })

    it("a second language textbox is not more lines of the first", () => {
        const two = { a: { items: [...slide("one", "two").items, ...slide("isa", "dalawa").items] }, b: slide("after") } as any
        const at = (shownUntil: number) => pickNextLine({ layout: [{ id: "a" }, { id: "b" }] as any, index: 0, slides: two, shownUntil })
        expect(at(1)).toBe("two")
        expect(at(2)).toBe("after")
    })

    it("stays inside the slide while a max-lines output still has lines of it left", () => {
        expect(next(0, { shownUntil: 1 })).toBe("verse two")
        expect(next(0, { shownUntil: 2 })).toBe("Chorus line")
    })
})
