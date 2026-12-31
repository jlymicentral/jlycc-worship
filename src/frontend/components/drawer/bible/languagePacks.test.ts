import { describe, expect, it } from "vitest"
import { getSermonLanguagePack, SERMON_LANGUAGE_PACKS } from "./languagePacks"

describe("P2 #12: Sermon language packs", () => {
    it("exposes offline-ready sermon language packs including English + Filipino, English, Tagalog, and Spanish", () => {
        const ids = SERMON_LANGUAGE_PACKS.map((p) => p.id)
        expect(ids).toContain("both")
        expect(ids).toContain("en")
        expect(ids).toContain("tl")
        expect(ids).toContain("es")
        expect(ids).toContain("en-es")
        expect(SERMON_LANGUAGE_PACKS.every((p) => p.offlineReady && p.onlineReady)).toBe(true)
    })

    it("falls back safely to English + Filipino for unknown language IDs", () => {
        expect(getSermonLanguagePack("es").id).toBe("es")
        expect(getSermonLanguagePack("unknown-lang").id).toBe("both")
    })
})
