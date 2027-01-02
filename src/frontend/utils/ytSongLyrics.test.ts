import { describe, expect, it, vi } from "vitest"
vi.mock("../classes/Show", () => ({ ShowObj: class {} }))
vi.mock("../components/edit/scripts/itemHelpers", () => ({ DEFAULT_ITEM_STYLE: "" }))
vi.mock("../components/helpers/setShow", () => ({ setQuickAccessMetadata: (s: any) => s }))
vi.mock("../components/helpers/show", () => ({ checkName: (n: string) => n }))
vi.mock("../show/twoLines", () => ({ prepareSongShow: (s: any) => s }))
import { classifyPasteInput, cleanPastedLyrics, detectRepeatedSections, findSameTitleSongs, inferSongTitle, normalizeTitleKey } from "./ytSongLyrics"

describe("ytSongLyrics (repeat detection & same-title comparison)", () => {
    it("detects repeated unnamed stanzas as ONE Chorus group reused in layoutOrder", () => {
        const lyrics = [
            "Amazing grace how sweet the sound\nThat saved a wretch like me",
            "Praise God from whom all blessings flow\nPraise Him all creatures here below",
            "'Twas grace that taught my heart to fear\nAnd grace my fears relieved",
            "Praise God from whom all blessings flow\nPraise Him all creatures here below",
            "Praise Him above ye heavenly host\nPraise Father Son and Holy Ghost",
            "Praise Him above ye heavenly host\nPraise Father Son and Holy Ghost"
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
            s1: { name: "Rock of Ages", quickAccess: { metadata: { author: "Toplady" } } },
            s2: { name: "Rock of Ages (Hastings)", quickAccess: { metadata: { author: "Hastings" } } },
            s3: { name: "Be Thou My Vision", quickAccess: { metadata: { author: "Byrne" } } }
        }
        const cache = {
            s1: "Rock of Ages cleft for me",
            s2: "Let me hide myself in Thee",
            s3: "Be Thou my vision"
        }
        expect(normalizeTitleKey("Rock of Ages (Hastings)")).toBe("rock of ages")
        const matches = findSameTitleSongs("Rock of Ages", shows, cache)
        expect(matches).toHaveLength(2)
        expect(matches[0]).toMatchObject({ id: "s1", author: "Toplady", firstLine: "Rock of Ages cleft for me" })
        expect(matches[1]).toMatchObject({ id: "s2", author: "Hastings" })
    })

    it("classifies YouTube URLs (with/without scheme or inline text), non-YouTube URLs, and pasted lyrics text", () => {
        expect(classifyPasteInput("https://www.youtube.com/watch?v=NIBeO5bn6fA")).toEqual({ kind: "youtube", url: "https://www.youtube.com/watch?v=NIBeO5bn6fA" })
        expect(classifyPasteInput("https://youtu.be/NIBeO5bn6fA?t=12")).toEqual({ kind: "youtube", url: "https://youtu.be/NIBeO5bn6fA?t=12" })
        expect(classifyPasteInput("youtu.be/NIBeO5bn6fA")).toEqual({ kind: "youtube", url: "https://youtu.be/NIBeO5bn6fA" })
        expect(classifyPasteInput("www.youtube.com/watch?v=NIBeO5bn6fA")).toEqual({ kind: "youtube", url: "https://www.youtube.com/watch?v=NIBeO5bn6fA" })
        expect(classifyPasteInput("Check this https://youtu.be/NIBeO5bn6fA")).toEqual({ kind: "youtube", url: "https://youtu.be/NIBeO5bn6fA" })
        // QA2-E: multi-line share text (Title + YouTube URL)
        expect(classifyPasteInput("Amazing Grace [With Lyrics]\nhttps://youtu.be/NIBeO5bn6fA")).toEqual({ kind: "youtube", url: "https://youtu.be/NIBeO5bn6fA" })
        expect(classifyPasteInput("https://www.youtube.com/shorts/NIBeO5bn6fA").kind).toBe("youtube")
        expect(classifyPasteInput("https://www.youtube.com/live/NIBeO5bn6fA").kind).toBe("youtube")
        expect(classifyPasteInput("https://hymnary.org/text/amazing_grace")).toEqual({ kind: "other-url" })
        expect(classifyPasteInput("www.hymnary.org/text/amazing_grace")).toEqual({ kind: "other-url" })
        expect(classifyPasteInput("Amazing grace how sweet the sound\nThat saved a wretch like me").kind).toBe("text")
        expect(classifyPasteInput("   ")).toEqual({ kind: "empty" })
    })

    it("cleans messy caption junk ([Music], timestamps, SRT cues, duplicate lines when dedupe=true) and wraps without splitting words", () => {
        const messy = [
            "1",
            "00:00:01,000 --> 00:00:04,500",
            "[Music]",
            "(music)",
            "0:05 Amazing grace how sweet the sound",
            "0:07 Amazing grace how sweet the sound",
            "(Applause)",
            "♪ That saved a wretch like me",
            "[0:12] I once was lost but now am found and this line is intentionally very long so it wraps cleanly on a word boundary",
            "0:18",
            "Was blind but now I see"
        ].join("\n")

        const cleaned = cleanPastedLyrics(messy, { dedupe: true })
        expect(cleaned).not.toMatch(/\[Music\]|\(music\)|Applause|♪|-->|0:05|0:12|0:18/)
        // Duplicate consecutive line removed in caption mode
        expect(cleaned.match(/Amazing grace how sweet the sound/g)?.length).toBe(1)
        // Long line wrapped without splitting any word
        for (const line of cleaned.split("\n").filter(Boolean)) {
            expect(line.length).toBeLessThanOrEqual(64)
        }
        expect(cleaned.replace(/\n+/g, " ")).toContain("intentionally very long")
        expect(cleaned).toContain("word boundary")
        expect(inferSongTitle(cleaned)).toBe("Amazing grace how sweet the sound")
    })

    it("QA#1: preserves exact spacing on chord lines", () => {
        const input = "Am        F      C       G\nAmazing grace how sweet the sound"
        expect(cleanPastedLyrics(input)).toBe("Am        F      C       G\nAmazing grace how sweet the sound")
    })

    it("QA#2: never dedupes real repeated lines or repeated chord rows in pasted text", () => {
        const repeated = [
            "How firm a foundation",
            "How firm a foundation",
            "Ikaw lamang",
            "Ikaw lamang",
            "Ang aking sasambahin",
            "Ang aking sasambahin",
            "Holy, holy",
            "Holy, holy!",
            "G     D",
            "G     D"
        ].join("\n")
        const out = cleanPastedLyrics(repeated)
        expect(out.match(/How firm a foundation/g)?.length).toBe(2)
        expect(out.match(/Ikaw lamang/g)?.length).toBe(2)
        expect(out.match(/Ang aking sasambahin/g)?.length).toBe(2)
        expect(out).toContain("Holy, holy\nHoly, holy!")
        expect(out.match(/G     D/g)?.length).toBe(2)
    })

    it("QA#4 & minors: strips standalone and inline URLs, keeps inline (music) and lone 3:16 refs", () => {
        const input = [
            "Hear the (music) of heaven",
            "3:16 For God so loved the world",
            "https://youtu.be/NIBeO5bn6fA",
            "Praise Him https://example.org/song",
            "(music)",
            "Praise His holy name"
        ].join("\n")
        const out = cleanPastedLyrics(input)
        expect(out).toContain("Hear the (music) of heaven")
        expect(out).toContain("3:16 For God so loved the world")
        expect(out).toContain("Praise Him")
        expect(out).not.toContain("youtu.be")
        expect(out).not.toContain("example.org")
        expect(out.split("\n")).not.toContain("(music)")
    })

    it("QA2-A: strips all increasing YouTube transcript timestamps (>= 1:00 too) while keeping a lone 3:16", () => {
        const transcript = ["0:05", "Another song starts here", "1:02", "and goes on", "3:45", "until the end"].join("\n")
        expect(cleanPastedLyrics(transcript)).toBe("Another song starts here\nand goes on\n\nuntil the end")

        const inlineTs = ["0:05 Amazing grace how sweet the sound", "1:02 I once was lost", "2:15 Was blind but now I see"].join("\n")
        expect(cleanPastedLyrics(inlineTs)).toBe("Amazing grace how sweet the sound\nI once was lost\n\nWas blind but now I see")

        const loneRef = "3:16 For God so loved the world\nThat He gave His only Son"
        expect(cleanPastedLyrics(loneRef)).toBe("3:16 For God so loved the world\nThat He gave His only Son")
    })

    it("QA2-D: preserves leading and internal spacing on lyric lines directly under chord lines", () => {
        const indented = "    G\n    Amazing grace"
        expect(cleanPastedLyrics(indented)).toBe("    G\n    Amazing grace")

        const spaced = "G            C\nAmazing      grace"
        expect(cleanPastedLyrics(spaced)).toBe("G            C\nAmazing      grace")
    })

    it("QA minor: recognizes Chorus 2x as a section header and repeats it in layoutOrder", () => {
        const lyrics = [
            "[Verse 1]",
            "Amazing grace how sweet the sound",
            "",
            "Chorus 2x",
            "Praise God from whom all blessings flow",
            "",
            "[Verse 2]",
            "Twas grace that taught my heart to fear",
            "",
            "[Chorus 2x]"
        ].join("\n")
        const res = detectRepeatedSections(lyrics)
        expect(res.sections.map((s) => s.label)).toEqual(["Verse 1", "Chorus", "Verse 2"])
        expect(res.layoutOrder).toEqual([0, 1, 1, 2, 1, 1])
    })

    it("infers title from first lyric line while skipping section headers and chords", () => {
        expect(inferSongTitle("[Verse 1]\nG        C\nAmazing grace, how sweet the sound!")).toBe("Amazing grace, how sweet the sound")
    })
})
