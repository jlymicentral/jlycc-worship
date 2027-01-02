import { describe, expect, it, vi } from "vitest"

vi.mock("./songs", () => ({ normalizeTitleKey: (s: string) => s }))
vi.mock("../classes/Show", () => ({ ShowObj: class { settings: any = {}; meta: any = {}; slides: any = {}; layouts: any = {} } }))
vi.mock("../components/edit/scripts/itemHelpers", () => ({ DEFAULT_ITEM_STYLE: "" }))
vi.mock("../components/helpers/setShow", () => ({ setQuickAccessMetadata: (s: any) => s }))
vi.mock("../components/helpers/show", () => ({ checkName: (n: string) => n }))
vi.mock("../show/twoLines", () => ({ prepareSongShow: (s: any) => s }))

import { buildShowFromStructuredLyrics, cleanPastedLyrics } from "./ytSongLyrics"
import { isChordLine } from "../show/chordSheet"

const headings = ["[Intro]", "[Verse 1: Lead Singer & Choir]", "[Chorus: Lead Singer & Choir]", "Chorus:", "(Bridge)", "[x2]", "Verse 2", "[Pre-Chorus]", "(x2)", "Koro 2"]
const sung = ["(Hallelujah)", "Chorus of angels sing", "Bridge of grace I cross", "Verse by verse I learn", "When I survey the wondrous cross", "On which the Prince of glory died", "Amen, so be it"]

describe("a fetched or pasted song", () => {
    it("comes in 2-line blocks without headings and keeps every sung line", () => {
        const raw = [...headings.slice(0, 5), ...sung.slice(0, 4), ...headings.slice(5), ...sung.slice(4)].join("\n")
        const out = cleanPastedLyrics(raw)
        expect(out.split("\n").filter(Boolean)).toEqual(sung)
        expect(out.split("\n\n").every((b) => b.split("\n").length <= 2)).toBe(true)
    })
    it("never separates a chord line from its lyric line, and keeps chords off the slides", () => {
        const out = cleanPastedLyrics("[Intro] G D\n\n[Verse]\n     G\nAmazing grace how sweet\n   C\nThe sound that saved\n     D\nA wretch like me\nG D")
        const blocks = out.split("\n\n")
        for (const block of blocks.slice(1)) expect(isChordLine(block.split("\n")[0]), block).toBe(true)
        expect(blocks[1]).toBe("     G\nAmazing grace how sweet\n   C\nThe sound that saved")
        expect(out).not.toMatch(/Intro|Verse/)
        const { show } = buildShowFromStructuredLyrics({ title: "A", lyrics: out, category: "song", categories: {}, linesPerSlide: 2 }) as any
        const text = Object.values<any>(show.slides).flatMap((s) => s.items.flatMap((i: any) => i.lines.map((l: any) => l.text[0].value)))
        expect(text.join("|")).not.toMatch(/\bG\b|Intro|Verse/)
    })
})

describe("heading formats from live results", () => {
    it("are dropped", () => {
        for (const h of ["[Coro]", "[Part I: Way Maker]", "[Letra de \"Way Maker\"]", "[MIDDLE EIGHT]", "[Refrain/Pre-chorus]", "[Chorus] [x2]", "Last Chorus", "(Repeat Refrain & Chorus2)", "(Repeat Verses 1 and 2, Chorus)", "x 3", "OUTRO:"]) expect(cleanPastedLyrics(`${h}\nSing`), h).toBe("Sing")
    })
    it("leaves lookalike lyric and chord lines", () => {
        for (const l of ["(How much more does he love you)", "(Let's sing along, y'all)", "(Praise Him) praise Him, all creatures here below", "There is a fountain filled (oh)", "ito tinitiyak ko:", "(Repeat after me)", "I will repeat the chorus", "[G] [D]", "[G]"]) expect(cleanPastedLyrics(`${l}\nSing`), l).toBe(`${l}\nSing`)
    })
})

describe("tab noise and notes", () => {
    const text = (lyrics: string) => Object.values<any>((buildShowFromStructuredLyrics({ title: "A", lyrics, category: "song", categories: {} }) as any).show.slides).flatMap((s) => s.items.flatMap((i: any) => i.lines.map((l: any) => l.text[0].value.replace("\u200b", "").trim()))).filter(Boolean)
    it("never reach a slide", () => {
        const raw = ["Artist: Test Choir", "Song: Amazing Grace", "Tabbed from this version:", "TABBED BY:NAME", "Listen to it for timing, it starts at 11:15", "With Capo at 4th:", "No Capo", "Capo on 1st fret", "Note: play softly", "| x Gb F Db | Ab / / / | x Gb F Db | Ab / / / |", "| x Gb F Db | Ab / / / | / / / / | / / / / |", "   D", "Amazing grace how sweet the sound", "     A", "That saved a wretch like me"].join("\n")
        const out = cleanPastedLyrics(raw)
        expect(out).toContain("     A\nThat saved a wretch like me")
        expect(text(out)).toEqual(["Amazing grace how sweet the sound", "That saved a wretch like me"])
    })
    it("keeps sung lines, and a lone A in lyrics without chords", () => {
        const sung = ["A", "Note by note I sing", "Song of my heart", "No capo can hold Him", "Listen to it, Lord", "x marks the spot"]
        expect(cleanPastedLyrics(sung.join("\n")).split("\n").filter(Boolean)).toEqual(sung)
        expect(text(cleanPastedLyrics(sung.join("\n")))).toEqual(sung)
    })
})
