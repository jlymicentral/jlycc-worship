import { describe, expect, it, vi } from "vitest"

vi.mock("../classes/Show", () => ({
    ShowObj: class {
        name = ""
        private = false
        category: string | null = "song"
        settings: any = { activeLayout: "", template: null }
        timestamps = { created: 0, modified: null, used: null }
        meta: any = {}
        slides: any = {}
        layouts: any = {}
        media: any = {}
        constructor(_priv: boolean, cat: string | null, layoutId: string) {
            this.category = cat
            this.settings.activeLayout = layoutId
        }
    }
}))
vi.mock("../components/edit/scripts/itemHelpers", () => ({ DEFAULT_ITEM_STYLE: "" }))
vi.mock("../components/helpers/setShow", () => ({ setQuickAccessMetadata: (s: any) => s }))
vi.mock("../components/helpers/show", () => ({ checkName: (n: string) => n }))

import { buildShowFromStructuredLyrics, cleanPastedLyrics, inferSongTitle } from "./ytSongLyrics"
import { SONG_TEMPLATE } from "../show/twoLines"

describe("auto song creation (zero manual slide setup)", () => {
    it("turns messy caption text into a ready-to-project 2-line-per-slide song with mwSong theme and song category", () => {
        const messyCaptions = [
            "[Music]",
            "0:04 Amazing grace how sweet the sound",
            "0:04 Amazing grace how sweet the sound",
            "0:08 That saved a wretch like me",
            "0:12 I once was lost but now am found",
            "0:16 Was blind but now I see",
            "",
            "[Chorus]",
            "♪ Praise God praise God",
            "Praise God from whom all blessings flow",
            "Praise Him all creatures here below",
            "Praise Him above ye heavenly host",
            "",
            "Twas grace that taught my heart to fear",
            "And grace my fears relieved",
            "How precious did that grace appear",
            "The hour I first believed",
            "",
            "[Chorus]",
            "Praise God praise God",
            "Praise God from whom all blessings flow",
            "Praise Him all creatures here below",
            "Praise Him above ye heavenly host"
        ].join("\n")

        const cleaned = cleanPastedLyrics(messyCaptions, { dedupe: true })
        const title = inferSongTitle(cleaned)
        const { show } = buildShowFromStructuredLyrics({ title, lyrics: cleaned, category: "song", categories: {} })

        expect(show.category).toBe("song")
        expect(show.settings.template).toBe(SONG_TEMPLATE)
        expect(show.name).toBe("Amazing grace how sweet the sound")

        const layoutSlides = Object.values(show.layouts)[0].slides
        // Verse 1, Chorus, Verse 2, Chorus (reused in order)
        expect(layoutSlides).toHaveLength(4)
        expect(layoutSlides[1].id).toBe(layoutSlides[3].id)

        // Every slide (parent and child) has at most 2 lines and no junk
        for (const slide of Object.values(show.slides)) {
            const lines = (slide.items || []).flatMap((it) => it.lines || [])
            expect(lines.length).toBeGreaterThan(0)
            expect(lines.length).toBeLessThanOrEqual(2)
            for (const line of lines) {
                const text = (line.text || []).map((t) => t.value).join("")
                expect(text).not.toMatch(/\[Music\]|0:04|♪/)
            }
        }
    })

    it("auto-detects repeated unlabelled Chorus from plain pasted text and builds 2-line slides", () => {
        const plain = [
            "Amazing grace how sweet the sound\nThat saved a wretch like me\nI once was lost but now am found\nWas blind but now I see",
            "'Twas grace that taught my heart to fear\nAnd grace my fears relieved\nHow precious did that grace appear\nThe hour I first believed",
            "Amazing grace how sweet the sound\nThat saved a wretch like me\nI once was lost but now am found\nWas blind but now I see",
            "'Twas grace that taught my heart to fear\nAnd grace my fears relieved\nHow precious did that grace appear\nThe hour I first believed"
        ].join("\n\n")

        const cleaned = cleanPastedLyrics(plain)
        const { show } = buildShowFromStructuredLyrics({ title: inferSongTitle(cleaned), lyrics: cleaned, category: "song", categories: {} })

        expect(show.category).toBe("song")
        expect(show.settings.template).toBe(SONG_TEMPLATE)
        const layout = Object.values(show.layouts)[0].slides
        expect(layout).toHaveLength(4)
        // Both repeated blocks are shared groups, each split into 2 slides (parent + 1 child of 2 lines)
        const firstGroup = show.slides[layout[0].id]
        expect(firstGroup.children).toHaveLength(1)
        expect(firstGroup.items[0].lines).toHaveLength(2)
        expect(show.slides[firstGroup.children![0]].items[0].lines).toHaveLength(2)
    })

    it("QA#1 & QA#7: preserves chord alignment and never separates a chord line from its lyric line when chunking", () => {
        const noBlanksWithChords = [
            "Intro line",
            "Am        F",
            "Amazing grace how sweet the sound",
            "F      C",
            "That saved a wretch like me",
            "C       G",
            "I once was lost but now am found",
            "G",
            "Was blind but now I see"
        ].join("\n")

        const cleaned = cleanPastedLyrics(noBlanksWithChords)
        const { show } = buildShowFromStructuredLyrics({ title: "Amazing Grace", lyrics: cleaned, category: "song", categories: {} })
        const layout = Object.values(show.layouts)[0].slides
        const orderedSlides = layout.flatMap((entry) => {
            const parent = show.slides[entry.id]
            return [parent, ...(parent.children || []).map((cid) => show.slides[cid])]
        })
        const allChords = orderedSlides.flatMap((s) =>
            (s.items || []).flatMap((it) => (it.lines || []).flatMap((l) => (l.chords || []).map((c) => ({ key: c.key, pos: c.pos }))))
        )
        // All chords including the trailing G over "Was blind but now I see" are preserved
        expect(allChords.map((c) => c.key)).toEqual(["Am", "F", "F", "C", "C", "G", "G"])
        // Column spacing of "Am        F" (0 and 10) is preserved
        expect(allChords[0]).toEqual({ key: "Am", pos: 0 })
        expect(allChords[1]).toEqual({ key: "F", pos: 10 })
    })

    it("QA2-D: keeps chord alignment over indented or spaced lyric lines", () => {
        const spaced = "G            C\nAmazing      grace"
        const { show } = buildShowFromStructuredLyrics({ title: "Spaced", lyrics: cleanPastedLyrics(spaced), category: "song", categories: {} })
        const line = Object.values(show.slides)[0].items[0].lines![0]
        const text = line.text.map((t) => t.value).join("")
        const cPos = line.chords!.find((c) => c.key === "C")!.pos
        expect(text.slice(cPos)).toBe("grace")
    })
})
