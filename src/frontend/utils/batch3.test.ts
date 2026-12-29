import { describe, expect, it, vi } from "vitest"
import { get } from "svelte/store"

vi.mock("../components/output/clear", () => ({ clearAll: vi.fn() }))
vi.mock("../components/drawer/bible/bibleFast", () => ({ bibleFastEnter: vi.fn(async () => true) }))
vi.mock("../components/drawer/bible/scripture", () => ({ ensureBundledBibles: vi.fn(async () => {}), loadJsonBible: vi.fn(async () => null) }))

import { extractSongBpm } from "../components/drawer/audio/bandEngine"
import { formatSessionHtml, formatSessionMarkdown, formatSessionWordDoc, generateSermonNotes, sermonSessions } from "../components/drawer/bible/sermonSession"
import { resolveInheritedBackground } from "./inheritBackground"
import { addRehearsalLink, readRehearsalLinks, removeRehearsalLink } from "./songYtRef"
import { buildCameraBibleSplitTemplate, buildScrollingTickerOverlay } from "./worshipPresets"
import { applyPedalScroll, resolvePedalAction } from "../../server/stage/util/footPedal"

describe("Batch 3 (v0.9.18) — 7 worship UX features", () => {
    it("1. extracts and clamps song BPM from show metadata for Band Mode metronome", () => {
        expect(extractSongBpm({ meta: { BPM: "74" } })).toBe(74)
        expect(extractSongBpm({ meta: { tempo: 128.4 } })).toBe(128)
        expect(extractSongBpm({ meta: { "Song BPM": "300" } })).toBe(240)
        expect(extractSongBpm({ meta: { BPM: "20" } })).toBe(40)
        expect(extractSongBpm({ meta: {} })).toBeNull()
    })

    it("2. manages per-song rehearsal links (YouTube/MP3 URLs) safely with validation & dedup", () => {
        expect(addRehearsalLink([], "javascript:alert(1)")).toBeNull()
        const withYt = addRehearsalLink([], "https://youtu.be/dQw4w9WgXcQ")!
        expect(withYt).toHaveLength(1)
        expect(withYt[0].label).toBe("YouTube")

        const withMp3 = addRehearsalLink(withYt, "https://example.com/tracks/grace.mp3")!
        expect(withMp3).toHaveLength(2)
        expect(withMp3[1].label).toBe("MP3")

        // Dedup & read/remove
        expect(addRehearsalLink(withMp3, "https://example.com/tracks/grace.mp3")).toHaveLength(2)
        expect(readRehearsalLinks({ rehearsalLinks: withMp3 })).toEqual(withMp3)
        expect(removeRehearsalLink(withMp3, 0)).toEqual([withMp3[1]])
    })

    it("3. builds a scrolling ticker overlay preset with right-to-left marquee", () => {
        const ticker = buildScrollingTickerOverlay("Sunday Service 9AM")
        expect(ticker.name).toBe("Scrolling Ticker")
        expect(ticker.items).toHaveLength(1)
        expect(ticker.items[0].scrolling?.type).toBe("right_left")
        expect(ticker.items[0].lines?.[0].text?.[0].value).toBe("Sunday Service 9AM")
    })

    it("4. builds a one-click Camera + Bible 50/50 split layout preset", () => {
        const split = buildCameraBibleSplitTemplate()
        expect(split.name).toBe("Camera + Bible Split")
        expect(split.items).toHaveLength(2)
        expect(split.items[0].type).toBe("media")
        expect(split.items[0].style).toContain("width: 960px")
        expect(split.items[1].style).toContain("left: 990px")
    })

    it("5. generates AI sermon notes from transcript and includes them in Markdown, PDF HTML, and Word DOC exports", async () => {
        sermonSessions.set([
            {
                id: "s-batch3",
                title: "Grace Sermon",
                startedAt: 1700000000000,
                endedAt: 1700001800000,
                transcript: [{ id: "t1", at: 1700000001000, text: "God so loved the world in John 3:16." }],
                detections: [{ id: "d1", reference: "John 3:16", confidence: 0.96, heardAt: 1700000002000, verseText: "For God so loved the world." } as any]
            }
        ])
        const askAi = vi.fn(async () => ({ ok: true, text: "- Main Theme: God's Love\n- Key Verse: John 3:16" }))
        const res = await generateSermonNotes("s-batch3", askAi)
        expect(res.ok).toBe(true)
        expect(askAi).toHaveBeenCalledTimes(1)

        const updated = get(sermonSessions).find((s) => s.id === "s-batch3")!
        expect(formatSessionMarkdown(updated)).toContain("## Sermon Notes")
        expect(formatSessionHtml(updated)).toContain("<h2>Sermon Notes</h2>")
        expect(formatSessionWordDoc(updated)).toContain("Main Theme: God&#39;s Love".replace("&#39;", "'"))
    })

    it("6. inherits previous service item background only when enabled and not cleared or overridden", () => {
        expect(resolveInheritedBackground({ slideBackground: null, hasClearBackgroundAction: false, inheritEnabled: true, previousBackgroundPath: "/bg.mp4" })).toEqual({ background: "/bg.mp4", inherited: true })
        expect(resolveInheritedBackground({ slideBackground: "/own.mp4", hasClearBackgroundAction: false, inheritEnabled: true, previousBackgroundPath: "/bg.mp4" })).toEqual({ background: "/own.mp4", inherited: false })
        expect(resolveInheritedBackground({ slideBackground: null, hasClearBackgroundAction: true, inheritEnabled: true, previousBackgroundPath: "/bg.mp4" })).toEqual({ background: null, inherited: false })
        expect(resolveInheritedBackground({ slideBackground: null, hasClearBackgroundAction: false, inheritEnabled: false, previousBackgroundPath: "/bg.mp4" })).toEqual({ background: null, inherited: false })
    })

    it("7. maps Bluetooth foot pedal PageDown/PageUp to page turns on musician phone/tablet view", () => {
        expect(resolvePedalAction("PageDown", false, false)).toBe("next")
        expect(resolvePedalAction("PageUp", false, false)).toBe("prev")
        expect(resolvePedalAction("PageDown", true, false)).toBeNull()
        expect(resolvePedalAction("PageDown", false, true)).toBeNull()
        expect(resolvePedalAction("Enter", false, false)).toBeNull()

        const scrollBy = vi.fn()
        expect(applyPedalScroll({ scrollBy, clientHeight: 800 }, "next")).toBe(640)
        expect(scrollBy).toHaveBeenCalledWith({ top: 640, behavior: "smooth" })
        expect(applyPedalScroll({ scrollBy, clientHeight: 800 }, "prev")).toBe(-640)
    })
})
