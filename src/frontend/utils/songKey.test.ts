import { describe, expect, it, vi } from "vitest"

vi.mock("electron", () => ({ net: { fetch: vi.fn() } }))
vi.mock("../../electron/utils/requests", () => ({}))
vi.mock("./songs", () => ({ normalizeTitleKey: (s: string) => s }))
vi.mock("../classes/Show", () => ({ ShowObj: class { settings: any = {}; meta: any = {}; slides: any = {}; layouts: any = {} } }))
vi.mock("../components/edit/scripts/itemHelpers", () => ({ DEFAULT_ITEM_STYLE: "" }))
vi.mock("../components/helpers/setShow", () => ({ setQuickAccessMetadata: (s: any) => s }))
vi.mock("../components/helpers/show", () => ({ checkName: (n: string) => n }))
vi.mock("../show/twoLines", () => ({ prepareSongShow: (s: any) => s }))

import { buildShowFromStructuredLyrics, cleanPastedLyrics, detectRepeatedSections } from "./ytSongLyrics"
import { inlineChords, splitChords } from "../show/chordSheet"
import { getTransposedShowPayload } from "./singerKey"
import { LyricSearch } from "../../electron/utils/LyricSearch"
import { net } from "electron"

// as Ultimate Guitar serves it: tags around chords, the column is the syllable
const content = "[Verse]\r\n[tab]     [ch]G[/ch]           [ch]D/F#[/ch]\r\nAmazing grace how sweet[/tab]\r\n"
const html = `<div class="js-store" data-content="${JSON.stringify({ store: { page: { data: { tab_view: { wiki_tab: { content } } } } } }).replace(/"/g, "&quot;")}"></div>`

describe("chords from a search result", () => {
    it("stay over their syllable, and transposing never changes the saved show", async () => {
        vi.mocked(net.fetch).mockResolvedValue({ ok: true, text: async () => html } as any)
        const lyrics = cleanPastedLyrics(await LyricSearch.get({ source: "Ultimate Guitar", key: "u" } as any))
        const [chordLine, words] = lyrics.split("\n")
        expect(chordLine.indexOf("G")).toBe(5)
        expect(words).toBe("Amazing grace how sweet")
        expect(splitChords(inlineChords(lyrics).split("\n")[0]).chords.map((c) => [c.key, c.pos])).toEqual([["G", 5], ["D/F#", 17]])

        const flat = inlineChords(lyrics)
        expect(detectRepeatedSections(flat).sections.length).toBe(1)
        const { show } = buildShowFromStructuredLyrics({ title: "A", lyrics: flat, category: "song", categories: {}, linesPerSlide: 2 }) as any
        const saved = JSON.stringify(show)
        const keys = (offset: number) => Object.values<any>(getTransposedShowPayload(show, { offset }).slides).flatMap((s) => s.items.flatMap((i: any) => i.lines.flatMap((l: any) => (l.chords || []).map((c: any) => c.key))))
        expect(keys(2)).toEqual(["A", "E/G#"])
        expect(keys(-2)).toEqual(["F", "C/E"])
        expect(keys(0)).toEqual(["G", "D/F#"])
        expect(JSON.stringify(show)).toBe(saved)
    })
})
