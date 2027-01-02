import { describe, expect, it, vi } from "vitest"

// these reach into .svelte files, which this runner cannot read
vi.mock("../components/edit/scripts/itemHelpers", () => ({ DEFAULT_ITEM_STYLE: "" }))
vi.mock("../components/helpers/setShow", () => ({ setQuickAccessMetadata: (show: unknown) => show }))
vi.mock("../components/helpers/show", () => ({ checkName: (name: string) => name }))
vi.mock("../classes/Show", () => ({
    ShowObj: class {
        settings = {}
        meta = {}
    }
}))
import { buildShowFromStructuredLyrics } from "../utils/ytSongLyrics"
import { formatMusicianText } from "../utils/bandNashville"
import { transposeText } from "../utils/chordTranspose"
import { findUnknownChordTokens, inlineChords, isChordBracket, isChordLine, parseChordLine, splitChords, stripChordBrackets, stripChordsForOutput } from "./chordSheet"
import { splitLineChords } from "./wordBreak"

const sheet = `[Intro]
G  D/F#  Em7

[Verse]
G       C
Umaawit kami
D          Gsus4
Nagpupuri sa Iyo`

const lines = (text: string) => {
    const { show } = buildShowFromStructuredLyrics({ title: "Test", lyrics: text, category: "song", categories: {} })
    return Object.values(show.slides).flatMap((slide) => slide.items.flatMap((item) => item.lines || []))
}

describe("chords above lyrics", () => {
    it("knows chord lines from words", () => {
        for (const text of ["G  D/F#  Em7", "Am", "Bbmaj7 Csus4 (D)", "A7 Dm7b5"]) expect(isChordLine(text), text).toBe(true)
        for (const text of ["Ama namin", "Add to Him", "Be still", "[Verse]"]) expect(isChordLine(text), text).toBe(false)
    })

    it("stores chords over their letters and keeps them out of the projected text", () => {
        const all = lines(sheet)
        const text = all.map((a) => a.text![0].value.replace("\u200b", "").trim())
        expect(text).toEqual(["", "Umaawit kami", "Nagpupuri sa Iyo"])
        expect(all[1].chords!.map((c) => [c.key, c.pos])).toEqual([
            ["G", 0],
            ["C", 8]
        ])
        expect(all[2].chords!.map((c) => [c.key, c.pos])).toEqual([
            ["D", 0],
            ["Gsus4", 11]
        ])
        expect(all[0].chords!.map((c) => c.key)).toEqual(["G", "D/F#", "Em7"])
    })

    it("keeps trailing chords with their section and leaves plain lyrics alone", () => {
        expect(inlineChords("Ama namin\nG C")).toBe("Ama namin [G][C]")
        expect(inlineChords("Ama namin\nsa langit")).toBe("Ama namin\nsa langit")
        expect(splitChords("[not a chord] line").text).toBe("[not a chord] line")
    })

    it("changes key in the musicians view", () => {
        expect(formatMusicianText("[G]Umaawit [C]kami", { mode: "chords", songKey: "G", transpose: 2 })).toBe("[A]Umaawit [D]kami")
    })

    it("moves chords with their words when a long line is cut", () => {
        const [first, second] = splitLineChords("isa dalawa tatlo apat", 11, [{ pos: 0 }, { pos: 11 }, { pos: 17 }])
        expect(first).toEqual([{ pos: 0 }])
        expect(second).toEqual([{ pos: 0 }, { pos: 6 }])
    })
})

describe("suspended sevenths", () => {
    it("are chords", () => expect(isChordLine("G7sus E7sus4 Bm7 Asus")).toBe(true))
})

describe("extended chords and unknown markers (QA #2 & #3)", () => {
    it("accepts N.C., parenthesized, passing, barline, and bass-variant chords without leaking to lyrics", () => {
        expect(isChordLine("N.C.  G(add9)  Cmaj7(add9)  G/B-C  |G  x2")).toBe(true)
        expect(isChordLine("x2")).toBe(false)

        const input = "[N.C.] [G(add9)]Praise [Cmaj7(add9)]Him [G/B-C]now [|G]here [E/D#m]and [D/F#m]for [G/G7]ev[D/F3]er [x2] [foo]"
        const parsed = splitChords(input)
        expect(parsed.text).not.toMatch(/\[/)
        expect(parsed.chords.map((c) => c.key)).toEqual(["N.C.", "G(add9)", "Cmaj7(add9)", "G/B-C", "|G", "E/D#m", "D/F#m", "G/G7", "D/F3", "x2"])
        expect(parsed.stripped).toEqual(["[foo]"])
        expect(findUnknownChordTokens("[Verse]\n" + input)).toEqual(["[foo]"])
    })

    it("transposes altered extensions (#9, b9, b5, #11) and decorated/passing chords (QA #3 & N2)", () => {
        const line = "[F#m7b5]One [Bm7b5]two [E7#9]three [C7b9]four [Dmaj9#11]five [Am7]six"
        const expected = "[G#m7b5]One [C#m7b5]two [F#7#9]three [D7b9]four [Emaj9#11]five [Bm7]six"
        expect(transposeText(line, 2)).toBe(expected)
        expect(formatMusicianText(line, { mode: "chords", songKey: "C", transpose: 2 })).toBe(expected)

        const decorated = "[G/B-C]One [|G]two [C△7]three [Bø7]four [C°7]five [Am7*]six [G.]seven"
        const decoratedExpected = "[A/C#-D]One [|A]two [D△7]three [C#ø7]four [D°7]five [Bm7*]six [A.]seven"
        expect(transposeText(decorated, 2)).toBe(decoratedExpected)
        expect(formatMusicianText(decorated, { mode: "chords", songKey: "C", transpose: 2 })).toBe(decoratedExpected)
    })

    it("detects decorated chord lines and never leaks chords into main output or eats real lyrics (ROG blocker & N5)", () => {
        const chordLines = ["Em      [N.C.]", "G   [G/B]   C", "| G / / / | C |", "| G / C |", "C△7  G.", "Am7*   G", "Bø7  C°7", "N.C.", "(N.C.)", "G C (2x)", "G C [x2]"]
        for (const cl of chordLines) {
            expect(isChordLine(cl), `should be chord line: ${cl}`).toBe(true)
            const built = lines(`[Chorus]\n${cl}\nchorus next words`)
            const lyricTexts = built
                .map((l) =>
                    (l.text || [])
                        .map((t) => t.value)
                        .join("")
                        .replace("\u200b", "")
                        .trim()
                )
                .filter(Boolean)
            expect(lyricTexts, `leaked chord for: ${cl}`).toEqual(["chorus next words"])
        }

        const lyricLines = ["A", "A.", "(A)", "Amin", "Amin.", "Amin, Amin", "Amin x2", "Amin (2x)", "Amin -", "Ano", "Ano,", "Amaj", "Ano [G]", "[C] Ano", "Am I", "Be still", "Go", "Stop", "Hold", "break", "Ama namin", "Add to Him", "I am", "[Verse]", "x2"]
        for (const ll of lyricLines) {
            expect(isChordLine(ll), `must not eat lyric: ${ll}`).toBe(false)
        }

        // Tagalog stanza with Amin / Ano / Amaj / (A) keeps every lyric word intact
        for (const middle of ["Amin", "Amin.", "Amin, Amin", "Amin x2", "Amin (2x)", "Ano", "Ano,", "(A)", "Amaj"]) {
            const built = lines(`[Verse]\nSa iyo ang papuri\n${middle}\nSa iyo ang lahat`)
            const lyricTexts = built.map((l) => (l.text || []).map((t) => t.value).join("").trim()).filter(Boolean)
            expect(lyricTexts, `lost lyric line: ${middle}`).toEqual(["Sa iyo ang papuri", middle, "Sa iyo ang lahat"])
        }

        // Finding 2: long chords recognized regardless of length
        for (const longChord of ["Gmaj7(add9)/B", "Cmaj7(add9)/E", "F#m7(add11)/C#", "Cmaj7(add9,13)"]) {
            expect(isChordBracket(longChord), longChord).toBe(true)
            const parsed = splitChords(`[${longChord}]Praise Him`)
            expect(parsed.text).toBe("Praise Him")
            expect(parsed.chords.map((c) => c.key)).toEqual([longChord])
        }

        // Finding 3 & M2: extended chord lines, section/key/capo prefixes, Amin/Amaj with clear chords, lowercase chord lines, and inline markers
        const extraChordLines = [
            "C6/9  G",
            "C/9  D",
            "G % D",
            "G | % |",
            "G ~ D",
            "G → D",
            "G > D",
            "G^ D",
            "<G> D",
            "{G} {D}",
            "g d em",
            "Intro: G D C",
            "Intro G D C",
            "CHORUS: G D",
            "Pre Chorus: G D",
            "Last Chorus: G D",
            "Key: G",
            "Capo 2: G D",
            "4x: G D",
            "G D (repeat)",
            "Amin F C G",
            "F C Amin G",
            "Amaj E F#m"
        ]
        for (const cl of extraChordLines) {
            expect(isChordLine(cl), `should be chord line: ${cl}`).toBe(true)
            const built = lines(`[Verse]\n${cl}\nPraise the Lord`)
            const lyricTexts = built.map((l) => (l.text || []).map((t) => t.value).join("").replace("\u200b", "").trim()).filter(Boolean)
            expect(lyricTexts, `leaked chord for: ${cl}`).toEqual(["Praise the Lord"])
        }
        expect(parseChordLine("Amin F C G").map((c) => c.key)).toEqual(["Amin", "F", "C", "G"])
        expect(parseChordLine("Amaj E F#m").map((c) => c.key)).toEqual(["Amaj", "E", "F#m"])
        for (const inline of ["[| G]", "[G D]", "[N C]", "[Repeat 2x]", "[Am7 ]"]) {
            expect(splitChords(`${inline}Sing`).text).toBe("Sing")
        }

        // Structural final-output guard (M1: non-song text like G12, A - B, single letters kept intact by stripChordBrackets)
        expect(stripChordsForOutput("Em      [N.C.]")).toBe("")
        expect(stripChordsForOutput("[Gmaj7(add9)/B]Sa iyo [N.C.]ang papuri")).toBe("Sa iyo ang papuri")
        expect(stripChordsForOutput("Amin, Amin")).toBe("Amin, Amin")
        expect(stripChordsForOutput("Ano [G]")).toBe("Ano ")
        for (const nonSong of ["G12", "A - B", "B", "C)", "D.", "Ending B"]) {
            expect(stripChordBrackets(nonSong)).toBe(nonSong)
        }

        // N5 & Finding 5: no exponential backtracking on long digit runs (bare or inside parens)
        const t0 = performance.now()
        expect(isChordLine("A" + "1".repeat(40) + "z")).toBe(false)
        expect(isChordLine("C(" + "1".repeat(40) + "z")).toBe(false)
        expect(performance.now() - t0).toBeLessThan(50)
    })
})

describe("unsure chords and section cues", () => {
    it("are chord lines, so they never reach the projector", () => {
        for (const text of ["F Dm7 G ? G7", "Dm F G ? G7", "Ebm ? F# G#", "C (G - Ab) -> Koro 2", "C (G - Ab)-> Chorus 2"]) {
            expect(isChordLine(text), text).toBe(true)
            expect(stripChordsForOutput(text), text).toBe("")
        }
        expect(splitChords(inlineChords("F Dm7 G ? G7\nDakilang katapatan").split("\n")[0]).text).toBe("Dakilang katapatan")
    })
    it("do not take lyric lines", () => {
        for (const text of ["A ?", "Sino ? Ikaw", "Why ? Because", "Ako ay aawit -> Koro 2", "Go -> Chorus", "Am I the one ?", "Koro 2", "Praise Him -> forever"]) expect(isChordLine(text), text).toBe(false)
    })
})
