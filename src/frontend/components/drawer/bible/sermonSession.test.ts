import { get } from "svelte/store"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("../../output/clear", () => ({ clearAll: vi.fn() }))
vi.mock("./bibleFast", () => ({ bibleFastEnter: vi.fn(async () => true) }))
vi.mock("./scripture", () => ({ ensureBundledBibles: vi.fn(async () => {}), loadJsonBible: vi.fn(async () => null) }))

import { liveDetections, liveTranscriptLines, recordLiveTranscript, resetLiveSermonState } from "./liveSermon"
import { deleteSermonSession, endCurrentSermonSession, formatSessionHtml, formatSessionMarkdown, formatSessionWordDoc, sermonSessions } from "./sermonSession"

beforeEach(() => {
    resetLiveSermonState()
    sermonSessions.set([])
})

describe("P1 #6: End session, saved history & MD/PDF/DOC export", () => {
    it("saves active transcript & detections into session history, resets workspace, and exports MD/HTML-PDF/DOC", () => {
        recordLiveTranscript("Basahin po natin Joshua chapter 3 verse 5", false, 1700000000000)
        expect(get(liveDetections)).toHaveLength(1)

        const saved = endCurrentSermonSession("Sunday Service Dec 27", 1700003600000)
        expect(saved).not.toBeNull()
        expect(saved?.title).toBe("Sunday Service Dec 27")
        expect(saved?.detections[0].reference).toBe("Joshua 3:5")
        expect(get(liveDetections)).toHaveLength(0)
        expect(get(liveTranscriptLines)).toHaveLength(0)
        expect(get(sermonSessions)).toHaveLength(1)

        const md = formatSessionMarkdown(saved!)
        expect(md).toContain("# Sunday Service Dec 27")
        expect(md).toContain("Joshua 3:5")

        const html = formatSessionHtml(saved!)
        expect(html).toContain("<h1>Sunday Service Dec 27</h1>")
        expect(html).toContain("Joshua 3:5")

        const doc = formatSessionWordDoc(saved!)
        expect(doc).toContain("urn:schemas-microsoft-com:office:word")
        expect(doc).toContain("Joshua 3:5")

        deleteSermonSession(saved!.id)
        expect(get(sermonSessions)).toHaveLength(0)
    })

    it("returns null when ending an empty session", () => {
        expect(endCurrentSermonSession()).toBeNull()
    })
})
