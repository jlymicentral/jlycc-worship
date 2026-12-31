import { describe, expect, it } from "vitest"
import { HIGHLIGHT_STYLE, highlightWords, verseWords } from "./verseHighlight"

const items = [
    {
        scriptureText: true,
        lines: [
            {
                text: [
                    { value: "1 ", style: "n;", customType: "disableTemplate" },
                    { value: "In the beginning God", style: "a;" }
                ]
            }
        ]
    },
    { lines: [{ text: [{ value: "Genesis 1:1", style: "r;" }] }] }
] as any

describe("verse word highlight", () => {
    it("lists the verse words without numbers or the reference", () => {
        expect(verseWords(items)).toEqual(["In", "the", "beginning", "God"])
    })

    it("colours only the picked words and leaves the original slide alone", () => {
        const out = highlightWords(items, [3])
        const parts = out[0].lines![0].text
        expect(parts.map((p) => [p.value, p.style])).toEqual([
            ["1 ", "n;"],
            ["In the beginning ", "a;"],
            ["God", "a;" + HIGHLIGHT_STYLE]
        ])
        expect(out[1]).toBe(items[1])
        expect(items[0].lines[0].text).toHaveLength(2)
        expect(highlightWords(items, [])).toEqual(items)
    })
})
