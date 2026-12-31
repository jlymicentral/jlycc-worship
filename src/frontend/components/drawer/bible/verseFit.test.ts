import { describe, expect, it } from "vitest"
import { fitVerseText } from "./verseFit"

const item = (value: string, textFit?: string) => ({ lines: [{ text: [{ value }] }], textFit }) as any

describe("fitVerseText", () => {
    it("turns shrink to fit on for verse text only, and keeps a choice made by hand", () => {
        const items = [item("{scripture_text}"), item("{scripture1_text}"), item("{scripture_reference}"), item("{scripture_text}", "none")]
        fitVerseText(items)
        expect(items.map((i) => i.textFit)).toEqual(["shrinkToFit", "shrinkToFit", undefined, "none"])
    })
})
