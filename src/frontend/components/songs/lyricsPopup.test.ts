import { describe, expect, it } from "vitest"
import { chordWords, songLyrics } from "./lyricsPopup"

describe("lyrics popup", () => {
    it("keeps each chord over its letter and words whole", () => {
        const words = chordWords("Salamat sa Iyo", [{ pos: 0, key: "G" }, { pos: 4, key: "C" }, { pos: 11, key: "D" }, { pos: 20, key: "Em" }])
        expect(words.map((w) => w.map((s) => s.text).join(""))).toEqual(["Salamat ", "sa ", "Iyo"])
        expect(words[0]).toEqual([{ chord: "G", text: "Sala" }, { chord: "C", text: "mat " }])
        expect(words[2]).toEqual([{ chord: "D", text: "Iyo" }, { chord: "Em", text: "" }])
    })

    it("lists the slides in layout order with repeats", () => {
        const slide = (group: string, value: string) => ({ group, items: [{ lines: [{ align: "", text: [{ value, style: "" }] }] }] })
        const show: any = { slides: { a: slide("Verse", "isa"), b: slide("Chorus", "dalawa") } }
        expect(songLyrics(show, [{ id: "a" }, { id: "b" }, { id: "b" }]).map((s) => `${s.group}:${s.lines[0].text}`)).toEqual(["Verse:isa", "Chorus:dalawa", "Chorus:dalawa"])
    })
})
