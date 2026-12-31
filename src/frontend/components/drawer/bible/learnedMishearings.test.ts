import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { get } from "svelte/store"
import {
    addLearnedMishearing,
    canLearnWord,
    clearLearnedMishearings,
    extractUnrecognisedBookRef,
    isStopword,
    LEARN_OFFER_WINDOW_MS,
    LEARNED_MISHEARINGS_KEY,
    listLearnedMishearings,
    loadLearnedMishearings,
    removeLearnedMishearing,
    resemblesBook
} from "./learnedMishearings"
import { BOOKS, detectProgressiveHint, detectReferences } from "./listenDetector"
import {
    acceptLearnOffer,
    dismissLearnOffer,
    learnedMishearings,
    noteManualVerseSearch,
    noteUnrecognisedTranscript,
    pendingLearnOffer,
    removeLearnedWord,
    resetLearnOfferState
} from "./listenStore"

function makeMemoryStorage() {
    const data = new Map<string, string>()
    return {
        getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
        setItem: (k: string, v: string) => void data.set(k, v),
        removeItem: (k: string) => void data.delete(k),
        clear: () => void data.clear()
    }
}

const EPHESIANS_IDX = BOOKS.findIndex((b) => b.name === "Ephesians")
const PHILIPPIANS_IDX = BOOKS.findIndex((b) => b.name === "Philippians")
const COLOSSIANS_IDX = BOOKS.findIndex((b) => b.name === "Colossians")
const JOHN_IDX = BOOKS.findIndex((b) => b.name === "John")

describe("learnedMishearings", () => {
    const origStorage = (globalThis as any).localStorage

    beforeEach(() => {
        ;(globalThis as any).localStorage = makeMemoryStorage()
        clearLearnedMishearings()
        resetLearnOfferState()
    })

    afterEach(() => {
        clearLearnedMishearings()
        resetLearnOfferState()
        ;(globalThis as any).localStorage = origStorage
    })

    it("rejects stopwords, known books, short words, digits, and multi-word phrases", () => {
        expect(isStopword("the")).toBe(true)
        expect(isStopword("chapter")).toBe(true)
        expect(isStopword("god")).toBe(true)
        expect(isStopword("natin")).toBe(true)
        expect(isStopword("ephesians")).toBe(true)
        expect(isStopword("efesios")).toBe(true)
        expect(isStopword("john")).toBe(true)

        expect(isStopword("gospel")).toBe(true)
        expect(isStopword("because")).toBe(true)
        expect(isStopword("people")).toBe(true)
        expect(isStopword("que")).toBe(true)
        expect(canLearnWord("gospel", JOHN_IDX).ok).toBe(false)
        expect(canLearnWord("because", JOHN_IDX).ok).toBe(false)
        expect(canLearnWord("people", PHILIPPIANS_IDX).ok).toBe(false)
        expect(canLearnWord("que", COLOSSIANS_IDX).ok).toBe(false)
        for (const w of ["romance", "genius", "number", "judge", "matter", "mother", "heroes", "salt", "joan"]) {
            expect(isStopword(w), w).toBe(true)
            expect(canLearnWord(w, JOHN_IDX).ok, w).toBe(false)
        }
        expect(resemblesBook("efficients", EPHESIANS_IDX)).toBe(true)
        expect(resemblesBook("colocenses", COLOSSIANS_IDX)).toBe(true)
        expect(resemblesBook("efficient", JOHN_IDX)).toBe(false)
        expect(resemblesBook("randomword", EPHESIANS_IDX)).toBe(false)
        expect(canLearnWord("a").ok).toBe(false)
        expect(canLearnWord("in").ok).toBe(false)
        expect(canLearnWord("1cor").ok).toBe(false)
        expect(canLearnWord("foo bar").ok).toBe(false)
        expect(addLearnedMishearing("the", EPHESIANS_IDX).ok).toBe(false)
        expect(addLearnedMishearing("mark", EPHESIANS_IDX).ok).toBe(false)
        expect(addLearnedMishearing("efishuns", 999).ok).toBe(false)
        expect(addLearnedMishearing("efishuns", -1).ok).toBe(false)
        expect(listLearnedMishearings()).toEqual([])
    })

    it("matches learned mishearings across detectReferences and detectProgressiveHint", () => {
        expect(detectReferences("efishuns chapter 4 verse 2").detected).toBe(false)
        expect(addLearnedMishearing("efishuns", EPHESIANS_IDX)).toEqual({ ok: true })

        expect(detectReferences("efishuns chapter 4 verse 2").top?.reference).toBe("Ephesians 4:2")
        expect(detectReferences("efishuns 2:8", { language: "en" }).top?.reference).toBe("Ephesians 2:8")
        expect(detectReferences("efishuns capítulo 4 versículo 2", { language: "es" }).top?.reference).toBe("Ephesians 4:2")
        expect(detectProgressiveHint("efishuns chapter 4")?.label).toBe("Ephesians 4")
    })

    it("persists to localStorage and reloads cleanly", () => {
        expect(addLearnedMishearing("filipiyans", PHILIPPIANS_IDX).ok).toBe(true)
        const raw = globalThis.localStorage.getItem(LEARNED_MISHEARINGS_KEY)
        expect(raw).toBeTruthy()
        expect(JSON.parse(raw!)).toEqual({ filipiyans: PHILIPPIANS_IDX })

        // Simulate reload from storage
        const loaded = loadLearnedMishearings()
        expect(loaded).toEqual({ filipiyans: PHILIPPIANS_IDX })
        expect(detectReferences("filipiyans chapter 4 verse 13").top?.reference).toBe("Philippians 4:13")
    })

    it("ignores malformed or poisoned entries in localStorage on load", () => {
        globalThis.localStorage.setItem(
            LEARNED_MISHEARINGS_KEY,
            JSON.stringify({ the: EPHESIANS_IDX, john: EPHESIANS_IDX, badidx: 999, efishuns: EPHESIANS_IDX })
        )
        const loaded = loadLearnedMishearings()
        expect(loaded).toEqual({ efishuns: EPHESIANS_IDX })
    })

    it("removes learned mishearings from memory, detector, and storage", () => {
        addLearnedMishearing("efishuns", EPHESIANS_IDX)
        expect(detectReferences("efishuns chapter 4 verse 2").detected).toBe(true)

        removeLearnedMishearing("efishuns")
        expect(detectReferences("efishuns chapter 4 verse 2").detected).toBe(false)
        expect(listLearnedMishearings()).toEqual([])
        expect(JSON.parse(globalThis.localStorage.getItem(LEARNED_MISHEARINGS_KEY)!)).toEqual({})
    })

    it("extracts only unrecognised '<word> [chapter] <ch> verse <n>' patterns", () => {
        expect(extractUnrecognisedBookRef("efishuns chapter four verse two")).toEqual({
            word: "efishuns",
            chapter: 4,
            verse: 2
        })
        expect(extractUnrecognisedBookRef("efishuns 4 verse 2")).toEqual({
            word: "efishuns",
            chapter: 4,
            verse: 2
        })
        expect(extractUnrecognisedBookRef("efishuns 4:2")).toEqual({
            word: "efishuns",
            chapter: 4,
            verse: 2
        })
        // Already recognised
        expect(extractUnrecognisedBookRef("Ephesians chapter four verse two")).toBeNull()
        // Stopword
        expect(extractUnrecognisedBookRef("love chapter four verse two")).toBeNull()
        // No verse pattern
        expect(extractUnrecognisedBookRef("efishuns chapter four")).toBeNull()
        expect(extractUnrecognisedBookRef("hello world today")).toBeNull()
    })

    it("offers one-click remember after manual correction and never learns silently", () => {
        const t0 = 1_000_000
        noteUnrecognisedTranscript("efishuns chapter four verse two", t0)
        // Not learned yet
        expect(detectReferences("efishuns chapter 4 verse 2").detected).toBe(false)

        // Manual search for matching chapter+verse shortly after
        noteManualVerseSearch(EPHESIANS_IDX, 4, [2], t0 + 15_000)
        expect(get(pendingLearnOffer)).toEqual({ word: "efishuns", bookIndex: EPHESIANS_IDX, bookName: "Ephesians" })
        // Still NOT learned until operator clicks Remember
        expect(detectReferences("efishuns chapter 4 verse 2").detected).toBe(false)

        // Accept offer
        expect(acceptLearnOffer()).toBe(true)
        expect(get(pendingLearnOffer)).toBeNull()
        expect(get(learnedMishearings)).toEqual([{ word: "efishuns", bookIndex: EPHESIANS_IDX, bookName: "Ephesians" }])
        expect(detectReferences("efishuns chapter 4 verse 2").top?.reference).toBe("Ephesians 4:2")

        // Remove via store helper
        removeLearnedWord("efishuns")
        expect(get(learnedMishearings)).toEqual([])
        expect(detectReferences("efishuns chapter 4 verse 2").detected).toBe(false)
    })

    it("does not offer after expiry or mismatch and supports dismiss", () => {
        const t0 = 2_000_000
        noteUnrecognisedTranscript("efishuns chapter four verse two", t0)
        // Mismatched verse
        noteManualVerseSearch(EPHESIANS_IDX, 4, [9], t0 + 5_000)
        expect(get(pendingLearnOffer)).toBeNull()
        // Expired window
        noteManualVerseSearch(EPHESIANS_IDX, 4, [2], t0 + LEARN_OFFER_WINDOW_MS + 1)
        expect(get(pendingLearnOffer)).toBeNull()

        // Dismiss clears offer without learning
        noteUnrecognisedTranscript("filipiyans chapter 4 verse 13", t0)
        noteManualVerseSearch(PHILIPPIANS_IDX, 4, [13], t0 + 1_000)
        expect(get(pendingLearnOffer)?.word).toBe("filipiyans")
        dismissLearnOffer()
        expect(get(pendingLearnOffer)).toBeNull()
        expect(detectReferences("filipiyans chapter 4 verse 13").detected).toBe(false)
    })
})
