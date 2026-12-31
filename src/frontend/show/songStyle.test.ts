import { describe, expect, it } from "vitest"
import { hasOwnStyle, withSongAnimation, withSongFont, withSongLook } from "./songFont"
import { fontGroups, isFontMissing } from "./fontGroups"

const box = () => ({ style: "width: 1820px;", lines: [{ align: "", text: [{ value: "made up words", style: "font-size: 100px;" }] }] })
const show = () => ({ slides: { a: { group: "Verse", settings: {}, items: [box()] }, b: { group: null, settings: {}, items: [box()] } }, layouts: {}, settings: {} }) as any
const family = (s: any, id: string) => /font-family: ([^;]+)/.exec(s.slides[id].items[0].lines[0].text[0].style)?.[1]
const measure = () => 100
const lato = { family: "'Lato'", size: 90 }
const lobster = { family: "'Lobster'", size: 90 }

describe("style of one slide or the whole song", () => {
    it("keeps a slide's own font through later song changes, unless asked to replace it", () => {
        const one = withSongFont(show(), lobster, measure, { slideIds: ["b"] })
        expect([family(one, "a"), family(one, "b")]).toEqual([undefined, "'Lobster'"])
        expect(one.settings.songFont).toBeUndefined()
        expect(hasOwnStyle(one)).toBe(true)

        const all = withSongFont(one, lato, measure)
        expect([family(all, "a"), family(all, "b")]).toEqual(["'Lato'", "'Lobster'"])

        const replaced = withSongFont(one, lato, measure, { replaceOwn: true })
        expect(family(replaced, "b")).toBe("'Lato'")
        expect(hasOwnStyle(replaced)).toBe(false)
    })

    it("does the same for animation, and never touches the input", () => {
        const input = show()
        const one = withSongAnimation(input, { type: "spin", duration: 300 }, { slideIds: ["a"] })
        expect(input.slides.a.items[0].actions).toBeUndefined()
        const all = withSongAnimation(one, { type: "fade", duration: 500 })
        expect([all.slides.a.items[0].actions!.transition!.type, all.slides.b.items[0].actions!.transition!.type]).toEqual(["spin", "fade"])
        const later = withSongLook(all, { transition: "1000" }, "m")
        expect(later.slides.a.items[0].actions!.transition!.type).toBe("spin")
        const off = withSongAnimation(all, null, { replaceOwn: true })
        expect(off.slides.a.items[0].actions!.transition).toBeUndefined()
    })
})

describe("font groups", () => {
    const system = ["'Montserrat'", "Zeta Sans", "Brush Script MT", "Alpha", "Lobster"]
    it("lists recommended, calligraphy, then the rest, without repeats", () => {
        const [recommended, calligraphy, installed] = fontGroups(system)
        expect(recommended.fonts).toContain("Montserrat")
        expect(calligraphy.fonts).toContain("Brush Script MT")
        expect(installed.fonts).toEqual(["Alpha", "Zeta Sans"])
        expect(fontGroups(system, "zeta")).toEqual([{ title: "Installed on this PC", fonts: ["Zeta Sans"] }])
    })
    it("warns only about a font that is not there", () => {
        expect(isFontMissing("'Papyrus'", system)).toBe(true)
        expect(isFontMissing("'Zeta Sans'", system)).toBe(false)
        expect(isFontMissing("'Great Vibes'", system)).toBe(false)
        expect(isFontMissing("", system)).toBe(false)
        expect(isFontMissing("'Papyrus'", [])).toBe(false)
    })
})
