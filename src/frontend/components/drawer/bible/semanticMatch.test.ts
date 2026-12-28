import { describe, expect, it } from "vitest"
import { createSemanticIndex } from "./semanticMatch"
import { createVoice, type QuoteVerse } from "./voice"
import { toDetectFn } from "./autopilotCore"
import { detectReferences } from "./listenDetector"

const SAMPLE_VERSES: QuoteVerse[] = [
    { book: 43, chapter: 3, verse: 16, text: "For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life." },
    { book: 19, chapter: 23, verse: 1, text: "The LORD is my shepherd; I shall not want." },
    { book: 50, chapter: 4, verse: 13, text: "I can do all things through Christ which strengtheneth me." },
    { book: 50, chapter: 4, verse: 6, text: "Be careful for nothing; but in every thing by prayer and supplication with thanksgiving let your requests be made known unto God." },
    { book: 45, chapter: 8, verse: 28, text: "And we know that all things work together for good to them that love God, to them who are the called according to his purpose." },
    { book: 1, chapter: 1, verse: 1, text: "In the beginning God created the heaven and the earth." }
]

describe("P2 #8: Semantic / paraphrase Bible verse detection", () => {
    it("matches a spoken paraphrase and caps confidence below auto-show threshold", () => {
        const index = createSemanticIndex(SAMPLE_VERSES)
        const hit = index.matchParaphrase("god loved the whole world and gave his only son so anyone who trusts him gets eternal life".split(" "))
        expect(hit?.reference).toBe("John 3:16")
        expect(hit!.confidence).toBeLessThan(0.8)

        const psalm = index.matchParaphrase("remember the lord is our shepherd so we will never lack anything".split(" "))
        expect(psalm?.reference).toBe("Psalms 23:1")
        expect(psalm!.confidence).toBeLessThan(0.8)
    })

    it("never returns a paraphrase hit for unrelated everyday speech", () => {
        const index = createSemanticIndex(SAMPLE_VERSES)
        const noise = index.matchParaphrase("please turn down the air conditioning in the back hallway near the parking lot".split(" "))
        expect(noise).toBeNull()
    })

    it("always emits suggest: true (0 auto-shown) when wired into createVoice", () => {
        const semantic = createSemanticIndex(SAMPLE_VERSES)
        const voice = createVoice({ detect: toDetectFn(detectReferences), semantic })
        const hits = voice.hear("because god loved the world and gave his only son so whoever trusts him gets eternal life", { at: 1000, settled: true })
        expect(hits.length).toBe(1)
        expect(hits[0].kind).toBe("verse")
        if (hits[0].kind === "verse") {
            expect(hits[0].reference).toBe("John 3:16")
            expect(hits[0].suggest).toBe(true)
            expect(hits[0].confidence).toBeLessThan(0.8)
        }
    })
})
