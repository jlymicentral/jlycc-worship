import { describe, expect, it } from "vitest"
import { applyKeepKeyToSheetMusic, chordColumns, effectiveSheetTranspose, leadSheet, leadSheetHtml } from "./leadSheet"

const slide = (group: string | null, text: string, chords: [number, string][] = [], children?: string[]) => ({ group, children, items: [{ lines: [{ text: [{ value: text }], chords: chords.map(([pos, key]) => ({ id: key, pos, key })) }] }] })
const show = {
    name: "Made Up <Song>",
    meta: { author: "Nobody", key: "G", BPM: "72", time: "4/4" },
    settings: { activeLayout: "l" },
    slides: {
        v: slide(
            "Verse",
            "first made up line",
            [
                [0, "G"],
                [6, "D/F#"]
            ],
            ["v2"]
        ),
        v2: slide(null, "second line"),
        c: slide("Chorus", "sing", [[0, "C"]])
    },
    layouts: { l: { slides: [{ id: "v" }, { id: "c" }, { id: "c" }, { id: "v" }] } }
} as any

describe("lead sheet", () => {
    it("keeps each section once and writes the order with repeats", () => {
        const sheet = leadSheet(show)
        expect(sheet.order).toEqual(["Verse", "Chorus ×2", "Verse"])
        expect(sheet.sections).toEqual([
            { name: "Verse", lines: ["[G]first [D/F#]made up line", "second line"] },
            { name: "Chorus", lines: ["[C]sing"] }
        ])
    })
    it("transposes chords and key together", () => {
        const sheet = leadSheet(show, 2)
        expect(sheet.key).toBe("A")
        expect(sheet.sections[0].lines[0]).toBe("[A]first [E/G#]made up line")
    })
    it("cuts a line at its chords and escapes song text", () => {
        expect(chordColumns("oh [G]yes")).toEqual([
            { chord: "", text: "oh " },
            { chord: "G", text: "yes" }
        ])
        expect(chordColumns("plain")).toEqual([{ chord: "", text: "plain" }])
        const html = leadSheetHtml(leadSheet(show))
        expect(html).toContain("Made Up &#60;Song&#62;")
        expect(html).toContain("Key G · 72 BPM · 4/4")
    })
    it("transposes chords even when the song has no written key (QA #4b)", () => {
        const keyless = { ...show, meta: { author: "Nobody" } }
        const sheet = leadSheet(keyless, 2)
        expect(sheet.key).toBe("")
        expect(sheet.sections[0].lines[0]).toBe("[A]first [E/G#]made up line")
    })
    it("stores a sheet offset on notation files when keeping a transposed key (QA #4a)", () => {
        const abc = { path: "/songs/grace.abc", name: "grace.abc" }
        const saved = applyKeepKeyToSheetMusic(abc, 2)
        expect(saved).toEqual({ path: "/songs/grace.abc", name: "grace.abc", transpose: 2 })
        expect(effectiveSheetTranspose(saved, 0)).toBe(2)
        expect(effectiveSheetTranspose(saved, -1)).toBe(1)

        const pdf = { path: "/songs/grace.pdf", name: "grace.pdf" }
        expect(applyKeepKeyToSheetMusic(pdf, 2)).toBe(pdf)
    })
    it("keeps stored unknown bracket chords visible on the lead sheet (QA N1)", () => {
        expect(chordColumns("[Refrain]Sing [C△7]now")).toEqual([
            { chord: "Refrain", text: "Sing " },
            { chord: "C△7", text: "now" }
        ])
    })
})
