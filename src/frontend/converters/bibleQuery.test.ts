import { describe, expect, it } from "vitest"
import { findBook, parseBibleQuery, stepVerse } from "./bibleQuery"

const q = (text: string) => parseBibleQuery(text)

describe("fast bible query", () => {
    it("parses the usual spoken and typed forms", () => {
        expect(q("jn 3:16")).toEqual({ book: 43, chapter: 3, verses: [16] })
        expect(q("john 3 16")).toEqual({ book: 43, chapter: 3, verses: [16] })
        expect(q("John 3.16")).toEqual({ book: 43, chapter: 3, verses: [16] })
        expect(q("1 cor 13:4-7")).toEqual({ book: 46, chapter: 13, verses: [4, 5, 6, 7] })
        expect(q("1cor 13:4")).toEqual({ book: 46, chapter: 13, verses: [4] })
        expect(q("II Timothy 3:16")).toEqual({ book: 55, chapter: 3, verses: [16] })
        expect(q("1 jn 1:9")).toEqual({ book: 62, chapter: 1, verses: [9] })
        expect(q("ps 23")).toEqual({ book: 19, chapter: 23, verses: [] })
        expect(q("revel 21:4")).toEqual({ book: 66, chapter: 21, verses: [4] })
    })

    it("understands Tagalog book names", () => {
        expect(q("Juan 3:16")).toEqual({ book: 43, chapter: 3, verses: [16] })
        expect(q("Mga Taga-Efeso 2:8-9")).toEqual({ book: 49, chapter: 2, verses: [8, 9] })
        expect(q("mga taga efeso 2 8")).toEqual({ book: 49, chapter: 2, verses: [8] })
        expect(q("1 Mga Taga-Corinto 13:4")).toEqual({ book: 46, chapter: 13, verses: [4] })
        expect(q("Mga Awit 23:1")).toEqual({ book: 19, chapter: 23, verses: [1] })
        expect(q("Mga Hebreo 11:1")).toEqual({ book: 58, chapter: 11, verses: [1] })
        expect(q("Pahayag 21:4")).toEqual({ book: 66, chapter: 21, verses: [4] })
        expect(q("1 Juan 4:8")).toEqual({ book: 62, chapter: 4, verses: [8] })
        expect(q("Santiago 1:5")).toEqual({ book: 59, chapter: 1, verses: [5] })
    })

    it("keeps similar books apart and refuses guesses", () => {
        expect(findBook("phil")).toBe(50)
        expect(findBook("philem")).toBe(57)
        expect(findBook("jud")).toBe(65)
        expect(findBook("j")).toBeNull()
        expect(q("hello world")).toBeNull()
        expect(q("john")).toBeNull()
        expect(q("john 3:9-2")).toBeNull()
        expect(q("")).toBeNull()
    })

    it("steps to the next and previous verse", () => {
        const start = q("john 3:16")!
        expect(stepVerse(start, 1).verses).toEqual([17])
        expect(stepVerse(start, -1).verses).toEqual([15])
        expect(stepVerse(q("john 3:1")!, -1).verses).toEqual([1])
        expect(stepVerse(q("1 cor 13:4-7")!, 1).verses).toEqual([8])
        expect(stepVerse(q("1 cor 13:4-7")!, -1).verses).toEqual([3])
        expect(stepVerse(q("ps 23")!, 1).verses).toEqual([1])
    })

    it("is fast", () => {
        const t = performance.now()
        for (let i = 0; i < 1000; i++) parseBibleQuery("mga taga-efeso 2:8-9")
        expect(performance.now() - t).toBeLessThan(250)
    })
})
