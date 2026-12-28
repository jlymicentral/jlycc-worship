import { describe, expect, it } from "vitest"
import { highlightMatchedWords, meaningSearchVerses } from "./meaningSearch"
import type { QuoteVerse } from "./voice"

const VERSES: QuoteVerse[] = [
    { book: 43, chapter: 3, verse: 16, text: "For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life." },
    { book: 19, chapter: 23, verse: 1, text: "The LORD is my shepherd; I shall not want." },
    { book: 50, chapter: 4, verse: 6, text: "Be careful for nothing; but in every thing by prayer and supplication with thanksgiving let your requests be made known unto God." },
    { book: 50, chapter: 4, verse: 13, text: "I can do all things through Christ which strengtheneth me." }
]

describe("P2 #9: Ranked meaning search", () => {
    it("ranks verses by concept/meaning even when exact words differ", () => {
        const res = meaningSearchVerses("anxious worry prayer thanksgiving", VERSES)
        expect(res.length).toBeGreaterThan(0)
        expect(res[0].reference).toBe("Philippians 4:6")
        expect(res[0].matchPercent).toBeGreaterThanOrEqual(30)
        expect(res[0].matchedTerms).toContain("pray")
    })

    it("highlights matched concept words safely without allowing raw HTML injection", () => {
        const html = highlightMatchedWords("<b>Trust</b> in the Lord & never fear", ["faith", "fear"])
        expect(html).not.toContain("<b>")
        expect(html).toContain("<mark class=\"meaning-hl\">Trust</mark>")
        expect(html).toContain("<mark class=\"meaning-hl\">fear</mark>")
        expect(html).toContain("&amp;")
    })
})
