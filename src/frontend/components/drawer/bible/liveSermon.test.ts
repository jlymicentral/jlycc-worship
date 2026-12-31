import { get } from "svelte/store"
import { beforeEach, describe, expect, it, vi } from "vitest"

const { bibleFastEnterMock } = vi.hoisted(() => ({
    bibleFastEnterMock: vi.fn(async () => true)
}))

vi.mock("./bibleFast", () => ({
    bibleFastEnter: bibleFastEnterMock,
    bibleFastAllVerses: vi.fn(async (known: string) => (known ? null : { ids: "test", list: [{ book: 43, chapter: 3, verse: 16, text: "A made-up <i>lantern</i> shines over the harbor" }] }))
}))
vi.mock("./scripture", () => ({
    ensureBundledBibles: vi.fn(async () => {}),
    loadJsonBible: vi.fn(async () => null)
}))

import {
    MAX_TRANSCRIPT_LINES,
    TRANSCRIPT_BUBBLE_MAX_CHARS,
    TRANSCRIPT_BUBBLE_PAUSE_MS,
    addDetectedReference,
    appendTranscriptSegment,
    clearQueue,
    detectionIndexForKey,
    filterQueueItems,
    findVerse,
    searchVerses,
    highlightTranscript,
    isCertainDetection,
    liveDetections,
    liveInterimText,
    liveSermonQueue,
    liveTranscriptLines,
    presentDetection,
    queueDetection,
    recordLiveTranscript,
    removeQueued,
    resetLiveSermonState
} from "./liveSermon"
import { detectReferences } from "./listenDetector"

beforeEach(() => {
    resetLiveSermonState()
    bibleFastEnterMock.mockClear()
})

describe("Live Sermon screen helpers & store", () => {
    it("highlights Bible references inline while preserving surrounding Taglish/English text", () => {
        const segs = highlightTranscript("Basahin po natin Acts 3:19 ngayon sa service.")
        expect(segs.some((s) => s.isRef && /Acts 3:19/i.test(s.text))).toBe(true)
        expect(segs.map((s) => s.text).join("")).toBe("Basahin po natin Acts 3:19 ngayon sa service.")
    })

    it("marks chapter-only or low-confidence detections as uncertain (never auto-presented)", () => {
        expect(isCertainDetection({ confidence: 0.92, endVerse: 19 })).toBe(true)
        expect(isCertainDetection({ confidence: 0.92, endVerse: null })).toBe(false)
        expect(isCertainDetection({ confidence: 0.72, endVerse: 19 })).toBe(false)
    })

    it("finds a reference split across fragments, but not across a long silence", () => {
        recordLiveTranscript("Let us read John chapter", false, 1000)
        recordLiveTranscript("three verse sixteen", false, 3000)
        expect(get(liveDetections).map((d) => d.reference)).toContain("John 3:16")

        resetLiveSermonState()
        recordLiveTranscript("Let us read John chapter", false, 1000)
        recordLiveTranscript("three verse sixteen", false, 60_000)
        expect(get(liveDetections)).toHaveLength(0)
    })

    it("records interim + finalized transcript, detects verses, supports Present & Queue, and keeps history after Clear Output", async () => {
        recordLiveTranscript("Let's turn to Acts 3", true, 1000)
        expect(get(liveInterimText)).toBe("Let's turn to Acts 3")

        recordLiveTranscript("Let's turn to Acts chapter 3 verse 19 repent and turn to God", false, 2000)
        expect(get(liveInterimText)).toBe("")
        expect(get(liveTranscriptLines)).toHaveLength(1)

        const dets = get(liveDetections)
        expect(dets).toHaveLength(1)
        expect(dets[0].reference).toBe("Acts 3:19")
        expect(dets[0].certain).toBe(true)

        // Queue and Present
        queueDetection(dets[0])
        expect(get(liveSermonQueue)).toHaveLength(1)

        const ok = await presentDetection(dets[0])
        expect(ok).toBe(true)
        expect(bibleFastEnterMock).toHaveBeenCalledWith("Acts 3:19", true, true)
        expect(get(liveDetections)[0].status).toBe("presented")

        removeQueued(dets[0].id)
        expect(get(liveSermonQueue)).toHaveLength(0)
        queueDetection(dets[0])
        clearQueue()
        expect(get(liveSermonQueue)).toHaveLength(0)
    })

    it("verse search by words finds the verse, and queues it once under the same key as a heard reference", async () => {
        const [hit] = await searchVerses("lantern harbor")
        expect(hit.reference).toBe("John 3:16")
        expect(hit.verseText).toBe("A made-up lantern shines over the harbor")
        queueDetection(hit)
        queueDetection((await searchVerses("harbor lantern"))[0])
        expect(get(liveSermonQueue)).toHaveLength(1)
        expect(hit.key).toBe(addDetectedReference(detectReferences("John 3:16").candidates[0], 1, false)?.key)
        // no Bible text for it: nothing to queue
        expect(await findVerse("John 3:16")).toBeNull()
    })

    it("maps keyboard digits 1-9 to detection indices and ignores typing targets and open modals", () => {
        expect(detectionIndexForKey("1", 3, false)).toBe(0)
        expect(detectionIndexForKey("3", 3, false)).toBe(2)
        expect(detectionIndexForKey("4", 3, false)).toBe(-1)
        expect(detectionIndexForKey("1", 3, true)).toBe(-1)
        expect(detectionIndexForKey("1", 3, false, true)).toBe(-1)
        expect(detectionIndexForKey("a", 3, false)).toBe(-1)
    })

    it("J-mw-141: LiveSermonView guards 1-9 against open popups/quickSearch and derives listening from aiSttStatus", async () => {
        const fs = await import("fs")
        const path = await import("path")
        const src = fs.readFileSync(path.join(__dirname, "LiveSermonView.svelte"), "utf8")
        expect(src).toMatch(/Boolean\(\$activePopup \|\| \$quickSearchActive\)/)
        expect(src).toMatch(/detectionIndexForKey\(hot,\s*\$liveDetections\.length,\s*typing,\s*modalOpen\)/)
        expect(src).toMatch(/\$:\s*listening\s*=\s*\$aiSttStatus\.state\s*===\s*"listening"/)
        expect(src).not.toMatch(/\blet\s+listening\s*=/)
    })

    it("P1 #5: filters queue items by All vs Scriptures tab", () => {
        const items = [
            { id: 1, reference: "Acts 3:19", key: "43:3:19:19", confidence: 0.92, certain: true, heardAt: 1, verseText: "", status: "queued" as const, kind: "scripture" as const },
            { id: 2, reference: "Sermon Slide 2", key: "slide:2", confidence: 0.9, certain: true, heardAt: 2, verseText: "", status: "queued" as const, kind: "slide" as const }
        ]
        expect(filterQueueItems(items, "all")).toHaveLength(2)
        expect(filterQueueItems(items, "scripture").map((x) => x.reference)).toEqual(["Acts 3:19"])
    })

    it("joins consecutive transcript segments into bubbles, heals glue words, and splits on pause or length", () => {
        let id = 1
        const nextId = () => id++
        let lines = appendTranscriptSegment([], "This", 1000, false, nextId)
        lines = appendTranscriptSegment(lines, "Sund", 1400, false, nextId)
        lines = appendTranscriptSegment(lines, "ay", 1600, true, nextId)
        expect(lines).toHaveLength(1)
        expect(lines[0].text).toBe("This Sunday")
        expect(lines[0].at).toBe(1000)

        // pause >= 3s starts a new bubble
        lines = appendTranscriptSegment(lines, "Welcome", 1600 + TRANSCRIPT_BUBBLE_PAUSE_MS, false, nextId)
        expect(lines).toHaveLength(2)
        expect(lines[1].text).toBe("Welcome")

        // char limit starts a new bubble
        const filler = "a".repeat(TRANSCRIPT_BUBBLE_MAX_CHARS - 2)
        lines = appendTranscriptSegment(lines, filler, 5000, false, nextId)
        expect(lines).toHaveLength(3)
        // glue still heals onto previous bubble even at max chars
        lines = appendTranscriptSegment(lines, "b", 5100, true, nextId)
        expect(lines).toHaveLength(3)
        expect(lines[2].text.endsWith("ab")).toBe(true)

        // cap retains newest MAX_TRANSCRIPT_LINES bubbles
        let many: typeof lines = []
        for (let i = 0; i < MAX_TRANSCRIPT_LINES + 5; i++) {
            many = appendTranscriptSegment(many, `line${i}`, i * (TRANSCRIPT_BUBBLE_PAUSE_MS + 100), false, nextId)
        }
        expect(many).toHaveLength(MAX_TRANSCRIPT_LINES)
        expect(many[0].text).toBe("line5")
    })

    it("detects a reference spread across several tiny segments while joining them into one bubble", () => {
        const parts = ["Philippians", "chapter", "one", "verse", "six"]
        parts.forEach((word, i) => recordLiveTranscript(word, false, 10_000 + i * 500))
        expect(get(liveDetections).map((d) => d.reference)).toContain("Philippians 1:6")
        expect(get(liveTranscriptLines)).toHaveLength(1)
        expect(get(liveTranscriptLines)[0].text).toBe("Philippians chapter one verse six")
    })
})
