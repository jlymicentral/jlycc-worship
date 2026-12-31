import { describe, expect, it } from "vitest"
import { inBatches } from "./inBatches"

describe("loading a large library", () => {
    it("asks for a few songs at a time and keeps the order", async () => {
        let pending = 0
        let most = 0
        const ids = Array.from({ length: 1500 }, (_, i) => i)
        const results = await inBatches(ids, async (id) => {
            most = Math.max(most, ++pending)
            await Promise.resolve()
            pending--
            return id * 2
        })

        expect(most).toBe(25)
        expect(results).toEqual(ids.map((id) => id * 2))
    })
})
