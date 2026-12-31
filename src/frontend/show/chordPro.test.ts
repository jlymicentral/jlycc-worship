import { describe, expect, it } from "vitest"
import { addChords, chordProToSong } from "./chordPro"

const file = "{title: Made Up Song}\n{key: G}\n\n{c:Verse}\n[G]First made [D]up line\nsecond line\n\n{soc}\n[C]Sing, sing!"

describe("ChordPro", () => {
    it("reads header and sections", () => {
        expect(chordProToSong(file)).toMatchObject({ title: "Made Up Song", key: "G", lyrics: "[Verse]\n[G]First made [D]up line\nsecond line\n\n[Chorus]\n[C]Sing, sing!" })
    })
    it("adds chords by matching words and leaves the words alone", () => {
        const line = (value: string) => ({ text: [{ value, style: "" }] })
        const show = { slides: { a: { items: [{ lines: [line("First made up line"), line("Sing sing"), line("another")] }] } } } as any
        const result = addChords(show, chordProToSong(file).lyrics)
        const lines = result.show.slides.a.items[0].lines!
        expect(result.added).toBe(2)
        expect(lines.map((a) => a.text![0].value)).toEqual(["First made up line", "Sing sing", "another"])
        expect(lines[0].chords!.map((a) => [a.key, a.pos])).toEqual([
            ["G", 0],
            ["D", 11]
        ])
        expect(show.slides.a.items[0].lines[0].chords).toBeUndefined()
    })
    it("skips {sot}...{eot} tab blocks so tablature never becomes lyrics (QA #3)", () => {
        const withTab = "{title: Tab Song}\n{sot}\ne|---3---|\nB|---0---|\n{eot}\n[G]Sing praise"
        expect(chordProToSong(withTab).lyrics).toBe("[G]Sing praise")
    })
})
