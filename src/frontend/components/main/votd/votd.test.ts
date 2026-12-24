import type { Bible } from "json-bible/lib/Bible"
import { describe, expect, it } from "vitest"
import { parseEngScriptureRefToNumbers as parse } from "../../../converters/bibleReference"
import { VERSES } from "./verses"
import { getBibleOrder, getVerses, votdFor } from "./votd"

describe("votdFor", () => {
    it("has 366 different references, one for every day of a leap year", () => {
        const days = Array.from({ length: 366 }, (_, i) => votdFor(new Date(2028, 0, 1 + i)))
        expect(new Set(days).size).toBe(366)
        expect(new Set(VERSES).size).toBe(366)
        expect(days).toEqual(VERSES)
        expect(votdFor(new Date(2028, 1, 29))).toBe(VERSES[59])
    })

    it("depends on the local date only, not on the year or the time", () => {
        expect(votdFor(new Date(2027, 2, 1, 0, 0))).toBe(votdFor(new Date(2028, 2, 1, 23, 59)))
        expect(votdFor(new Date(2027, 11, 31, 23, 59))).toBe(VERSES[365])
    })
})

describe("getBibleOrder", () => {
    const bibles = { old: { name: "Online", api: true }, a: { name: "A" }, b: { name: "B" }, kjv: { name: "KJV" }, both: { name: "Both", collection: { versions: ["b", "a"] } } } as any

    it("prefers the Bible in use, then the first installed, then KJV", () => {
        expect(getBibleOrder(bibles, "b")).toEqual(["b", "a", "kjv"])
        expect(getBibleOrder(bibles, "both")).toEqual(["b", "a", "kjv"])
        expect(getBibleOrder({ ...bibles, c: { name: "C" } }, "")).toEqual(["a", "kjv", "b", "c"])
    })

    it("skips Bibles that are not installed", () => {
        expect(getBibleOrder(bibles, "old")).toEqual(["a", "kjv", "b"])
        expect(getBibleOrder({ old: bibles.old }, "old")).toEqual([])
    })
})

describe("references", () => {
    it("can all be parsed", () => {
        const invalid = VERSES.filter((a) => {
            const ref = parse(a)
            return !ref?.book || !ref.chapter || !ref.verses.length || ref.verses.some((v) => !v)
        })
        expect(invalid).toEqual([])
        expect(parse("Song of Solomon 8:7")).toMatchObject({ book: 22, chapter: 8, verses: [7] })
    })

    it("resolves in a Bible, with its own book name and joined verses", () => {
        const bible: Bible = {
            name: "ADB",
            metadata: {},
            books: [
                {
                    number: 43,
                    name: "Juan",
                    chapters: [
                        {
                            number: 3,
                            verses: [
                                { number: 16, text: "Una" },
                                { number: 17, endNumber: 18, text: "Ikalawa" }
                            ]
                        }
                    ]
                }
            ]
        }
        expect(getVerses(bible, parse("John 3:16")!)).toEqual({ bookName: "Juan", text: "Una" })
        expect(getVerses(bible, parse("John 3:16-18")!)).toEqual({ bookName: "Juan", text: "Una Ikalawa" })
        expect(getVerses(bible, parse("John 3:19")!)).toBe(null)
        expect(getVerses(bible, parse("Luke 1:37")!)).toBe(null)
    })
})
