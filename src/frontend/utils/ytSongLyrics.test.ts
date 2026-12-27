import { describe, expect, it, vi } from "vitest"
vi.mock("../classes/Show", () => ({ ShowObj: class {} }))
vi.mock("../components/edit/scripts/itemHelpers", () => ({ DEFAULT_ITEM_STYLE: "" }))
vi.mock("../components/helpers/setShow", () => ({ setQuickAccessMetadata: (s: any) => s }))
vi.mock("../components/helpers/show", () => ({ checkName: (n: string) => n }))
vi.mock("../show/twoLines", () => ({ prepareSongShow: (s: any) => s }))
import { detectRepeatedSections, findSameTitleSongs, normalizeTitleKey } from "./ytSongLyrics"

describe("ytSongLyrics (repeat detection & same-title comparison)", () => {
    it("detects repeated unnamed stanzas as ONE Chorus group reused in layoutOrder", () => {
        const lyrics = [
            "I love You Lord\nOh Your mercy never fails me",
            "All my life You have been faithful\nAll my life You have been so so good",
            "I love Your voice\nYou have led me through the fire",
            "All my life You have been faithful\nAll my life You have been so so good",
            "Your goodness is running after\nIt is running after me",
            "Your goodness is running after\nIt is running after me"
        ].join("\n\n")

        const res = detectRepeatedSections(lyrics)
        // 4 unique sections: Verse 1, Chorus (reused 2x), Verse 2, Bridge (reused 2x)
        expect(res.sections.map((s) => `${s.label}:${s.globalGroup}:${s.count}`)).toEqual([
            "Verse 1:verse:1",
            "Chorus:chorus:2",
            "Verse 2:verse:1",
            "Bridge:bridge:2"
        ])
        expect(res.layoutOrder).toEqual([0, 1, 2, 1, 3, 3])
    })

    it("preserves explicit [Verse] / [Chorus] headers and still reuses identical Chorus", () => {
        const lyrics = "[Verse 1]\nLine A\n\n[Chorus]\nPraise Him\n\n[Verse 2]\nLine B\n\n[Chorus]\nPraise Him"
        const res = detectRepeatedSections(lyrics)
        expect(res.sections.map((s) => s.label)).toEqual(["Verse 1", "Chorus", "Verse 2"])
        expect(res.layoutOrder).toEqual([0, 1, 2, 1])
    })

    it("finds same-title songs with artist and first lyric line for side-by-side comparison", () => {
        const shows: any = {
            s1: { name: "Way Maker", quickAccess: { metadata: { author: "Sinach" } } },
            s2: { name: "Way Maker (Leeland)", quickAccess: { metadata: { author: "Leeland" } } },
            s3: { name: "Goodness of God", quickAccess: { metadata: { author: "Bethel" } } }
        }
        const cache = {
            s1: "You are here moving in our midst I worship You",
            s2: "You are here working in this place",
            s3: "I love You Lord"
        }
        expect(normalizeTitleKey("Way Maker (Leeland)")).toBe("way maker")
        const matches = findSameTitleSongs("Way Maker", shows, cache)
        expect(matches).toHaveLength(2)
        expect(matches[0]).toMatchObject({ id: "s1", author: "Sinach", firstLine: "You are here moving in our midst I worship You" })
        expect(matches[1]).toMatchObject({ id: "s2", author: "Leeland" })
    })
})
