import { describe, expect, it } from "vitest"
import { contextLineOffsets } from "./contextLyrics"

describe("context lyrics offsets", () => {
    it("first slide has no previous line", () => expect(contextLineOffsets(0, 5)).toEqual([0, 1]))
    it("middle slide has both neighbours", () => expect(contextLineOffsets(2, 5)).toEqual([-1, 0, 1]))
    it("last slide has no next line", () => expect(contextLineOffsets(4, 5)).toEqual([-1, 0]))
    it("single slide or temp content shows only the current one", () => {
        expect(contextLineOffsets(0, 1)).toEqual([0])
        expect(contextLineOffsets(null, 5)).toEqual([0])
    })
})
