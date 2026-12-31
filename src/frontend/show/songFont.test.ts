import { describe, expect, it } from "vitest"
import type { Show } from "../../types/Show"
import { clampSize, songOverflows, withSongFont } from "./songFont"

const show = () => ({ settings: { template: "mwSong" }, slides: { a: { items: [{ style: "height:904px;width:1820px;", textFit: "shrinkToFit", autoFontSize: 40, lines: [{ text: [{ value: "made up line", style: "font-family: 'Montserrat';font-size: 50px;color: #FFFFFF;" }] }] }] } } }) as any as Show

describe("song font", () => {
    it("puts one font and size on the whole song and switches auto size off", () => {
        const input = show()
        const out = withSongFont(input, { family: "'Arial'", size: 140 })
        const item = out.slides.a.items[0]
        expect(item.lines![0].text![0].style).toBe("font-family: 'Arial';font-size: 140px;color: #FFFFFF;")
        expect([item.textFit, item.autoFontSize, out.settings.songFont?.size]).toEqual(["none", undefined, 140])
        expect(input.slides.a.items[0].autoFontSize).toBe(40)
    })

    it("keeps the family when none is chosen, and limits the size", () => {
        expect(withSongFont(show(), { family: "", size: 80 }).slides.a.items[0].lines![0].text![0].style).toContain("font-family: 'Montserrat'")
        expect([clampSize(5), clampSize(999), clampSize(0)]).toEqual([30, 300, 100])
    })

    it("changes the color only when one is chosen", () => {
        const style = (color?: string) => withSongFont(show(), { family: "", size: 80, color }).slides.a.items[0].lines![0].text![0].style
        expect(style("#FFE066")).toContain("color: #FFE066;")
        expect(style("#FFE066")).not.toContain("#FFFFFF")
        expect(style()).toContain("color: #FFFFFF")
    })

    it("warns only when the wrapped lines are taller than the box", () => {
        expect(songOverflows(show(), 100, () => 900)).toBe(false)
        expect(songOverflows(show(), 300, () => 9000)).toBe(true)
    })
})

describe("song look", () => {
    const full = { family: "", size: 90, color: "#FFE066", align: "left" as const, vertical: "flex-end" as const, lineHeight: 1.5, uppercase: true, shadow: false, outline: 4, box: { color: "#000000", opacity: 50 } }
    const item = (input: Show) => input.slides.a.items[0]

    it("applies every choice where the slide reads it", () => {
        const out = item(withSongFont(show(), full))
        expect(out.lines![0].align).toBe("text-align: left;line-height: 1.5;")
        expect(out.align).toBe("align-items: flex-end;")
        expect(out.style).toContain("background-color: rgb(0 0 0 / 0.5);")
        for (const css of ["text-transform: uppercase;", "text-shadow: none;", "-webkit-text-stroke-width: 4px;", "color: #FFE066;"]) expect(out.lines![0].text![0].style).toContain(css)
    })

    it("leaves what is not chosen alone, and undoes one choice on its own", () => {
        const on = withSongFont(show(), full)
        const off = item(withSongFont(on, { ...full, uppercase: false, align: undefined }))
        expect(off.lines![0].text![0].style).not.toContain("text-transform")
        expect(off.lines![0].align).toBe("line-height: 1.5;")
    })

    it("goes back to the screen look without touching other styles, also after a second change", () => {
        const before = withSongFont(withSongFont(show(), full), { ...full, size: 200, color: "#00FF00" })
        item(before).lines![0].text![0].style += "font-style: italic;"
        const back = withSongFont(before, null)
        expect(item(back).lines![0].text![0].style).toBe("font-family: 'Montserrat';font-size: 50px;color: #FFFFFF;font-style: italic;")
        expect([item(back).style, item(back).textFit, item(back).beforeSongLook, back.settings.songFont]).toEqual(["height: 904px;width: 1820px;", "shrinkToFit", undefined, undefined])
    })

    it("counts line spacing in the overflow warning", () => {
        expect(songOverflows(show(), 300, () => 100, 1.2)).toBe(false)
        expect(songOverflows(show(), 300, () => 4000, 1.5)).toBe(true)
    })
})

describe("long words", () => {
    const long = "Pinakamakapangyarihang tagapagligtas"
    const input = () => {
        const out = show()
        out.slides.a.items[0].lines![0].text![0].value = long
        return out
    }
    const measure = (word: string, _family: string, size: number) => word.length * size * 0.6

    it("lowers the size until the longest word fits, without touching the words", () => {
        const out = withSongFont(input(), { family: "", size: 300 }, measure)
        const text = out.slides.a.items[0].lines![0].text![0]
        const size = Number(/font-size: (\d+)px/.exec(text.style)![1])
        expect(measure("Pinakamakapangyarihang", "", size)).toBeLessThanOrEqual(1820)
        expect(size).toBeLessThan(300)
        expect(text.value).toBe(long)
        expect(out.settings.songFont!.size).toBe(300)
    })

    it("keeps the chosen size when every word fits", () => {
        expect(withSongFont(input(), { family: "", size: 100 }, measure).slides.a.items[0].lines![0].text![0].style).toContain("font-size: 100px;")
    })
})
