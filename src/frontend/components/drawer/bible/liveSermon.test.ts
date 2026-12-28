import { get } from "svelte/store"
import { beforeEach, describe, expect, it, vi } from "vitest"

const { clearAllMock, bibleFastEnterMock } = vi.hoisted(() => ({
    clearAllMock: vi.fn(),
    bibleFastEnterMock: vi.fn(async () => true)
}))

vi.mock("../../output/clear", () => ({ clearAll: clearAllMock }))
vi.mock("./bibleFast", () => ({ bibleFastEnter: bibleFastEnterMock }))
vi.mock("./scripture", () => ({
    ensureBundledBibles: vi.fn(async () => {}),
    loadJsonBible: vi.fn(async () => null)
}))

import {
    clearOutputKeepHistory,
    clearQueue,
    detectionIndexForKey,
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

beforeEach(() => {
    resetLiveSermonState()
    clearAllMock.mockClear()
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

        // Clear Output must call clearAll() while keeping detection history, transcript, and queue intact
        clearOutputKeepHistory()
        expect(clearAllMock).toHaveBeenCalledTimes(1)
        expect(get(liveDetections)).toHaveLength(1)
        expect(get(liveTranscriptLines)).toHaveLength(1)
        expect(get(liveSermonQueue)).toHaveLength(1)

        removeQueued(dets[0].id)
        expect(get(liveSermonQueue)).toHaveLength(0)
        queueDetection(dets[0])
        clearQueue()
        expect(get(liveSermonQueue)).toHaveLength(0)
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
        expect(src).toMatch(/detectionIndexForKey\(e\.key,\s*\$liveDetections\.length,\s*typing,\s*modalOpen\)/)
        expect(src).toMatch(/\$:\s*listening\s*=\s*\$aiSttStatus\.state\s*===\s*"listening"/)
        expect(src).not.toMatch(/\blet\s+listening\s*=/)
    })
})
