import { describe, expect, it } from "vitest"
import { applyNumbered, detectProgressiveHint, detectReferences, type ListenLanguage } from "./listenDetector"

const hear = (text: string, language: ListenLanguage = "both") => detectReferences(text, { language }).top?.reference

describe("misheard long book names", () => {
    it.each([
        ["Efficients chapter four verse two", "Ephesians 4:2"],
        ["Efficiens chapter four verse two", "Ephesians 4:2"],
        ["Sabipos efficians chapter two verse eight", "Ephesians 2:8"],
        ["Ephesian chapter 2 verse 8", "Ephesians 2:8"],
        ["1 Corinthian chapter 4 verse 2", "1 Corinthians 4:2"],
        ["2 Corinthian chapter 5 verse 17", "2 Corinthians 5:17"],
        ["Philippian chapter 4 verse 13", "Philippians 4:13"],
        ["Filipians chapter 4 verse 13", "Philippians 4:13"],
        ["1 Thessalonian chapter 5 verse 16", "1 Thessalonians 5:16"],
        ["2 Thessalonian chapter 3 verse 3", "2 Thessalonians 3:3"],
        ["Galatian chapter 5 verse 22", "Galatians 5:22"],
        ["Colossian chapter 3 verse 2", "Colossians 3:2"],
        ["one Corinthians chapter 4 verse 2", "1 Corinthians 4:2"],
        ["one Corinthian chapter 4 verse 2", "1 Corinthians 4:2"],
        ["two Thessalonians chapter 3 verse 3", "2 Thessalonians 3:3"]
    ])("%s -> %s", (said, expected) => {
        expect(hear(said)).toBe(expected)
    })

    it.each([
        ["Primera de Thesalonicenses capítulo 5 versículo 16", "1 Thessalonians 5:16"],
        ["Colocenses capítulo 3 versículo 2", "Colossians 3:2"]
    ])("Spanish %s -> %s only in Spanish modes", (said, expected) => {
        expect(hear(said, "es")).toBe(expected)
        expect(hear(said, "en-es")).toBe(expected)
        expect(hear(said, "en")).toBeUndefined()
        expect(hear(said, "tl")).toBeUndefined()
        expect(hear(said, "both")).toBeUndefined()
    })

    it("surfaces misheard and 'one <numbered>' books in progressive hints", () => {
        expect(detectProgressiveHint("Sabipos efficians")).toMatchObject({ book: "Ephesians", chapter: null, verse: null })
        expect(detectProgressiveHint("one Corinthians")).toMatchObject({ book: "1 Corinthians", chapter: null, verse: null })
    })

    it("does not false-match negative cases", () => {
        expect(hear("efficient")).toBeUndefined()
        expect(hear("be efficient in everything you do")).toBeUndefined()
        expect(hear("Efficients without a number")).toBeUndefined()
        expect(detectProgressiveHint("efficient")).toBeNull()
        expect(hear("one John is enough")).toBeUndefined()
        expect(applyNumbered("one john is enough")).toBe("one john is enough")
        expect(hear("one John chapter 3 verse 16")).toBe("John 3:16")
    })
})
