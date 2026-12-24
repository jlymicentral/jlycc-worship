import { describe, expect, it } from "vitest"
import { contextLineOffsets } from "./contextLyrics"

const slides = (n: number, disabled: number[] = []) => Array.from({ length: n }, (_, i) => disabled.includes(i))

describe("context lyrics offsets", () => {
    it("first slide has no previous line", () => expect(contextLineOffsets(0, slides(5))).toEqual([0, 1]))
    it("middle slide has both neighbours", () => expect(contextLineOffsets(2, slides(5))).toEqual([-1, 0, 1]))
    it("last slide has no next line", () => expect(contextLineOffsets(4, slides(5))).toEqual([-1, 0]))
    it("single slide or temp content shows only the current one", () => {
        expect(contextLineOffsets(0, slides(1))).toEqual([0])
        expect(contextLineOffsets(null, slides(5))).toEqual([0])
    })
    it("skips disabled slides", () => {
        expect(contextLineOffsets(2, slides(5, [3, 4]))).toEqual([-1, 0])
        expect(contextLineOffsets(2, slides(5, [0, 1]))).toEqual([0, 1])
        expect(contextLineOffsets(2, slides(5, [1, 3]))).toEqual([-1, 0, 1])
    })
})
