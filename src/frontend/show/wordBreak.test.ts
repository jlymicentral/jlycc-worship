import { describe, expect, it } from "vitest"
import { wordPivot } from "./wordBreak"

const parts = (line: string, wished = -1) => {
    const at = wordPivot(line, Math.floor(line.length / 2), wished)
    return [line.slice(0, at).trim(), line.slice(at).trim()]
}

describe("breaking a long line", () => {
    it("cuts only at spaces, also when the middle falls inside a long word", () => {
        expect(parts("at Pinakamakapangyarihangtagapagligtasnatin kailanman")).toEqual(["at Pinakamakapangyarihangtagapagligtasnatin", "kailanman"])
        expect(parts("  mapagpala't-makapangyarihan,pinakadakila lahat", 15)).toEqual(["mapagpala't-makapangyarihan,pinakadakila", "lahat"])
    })
})
