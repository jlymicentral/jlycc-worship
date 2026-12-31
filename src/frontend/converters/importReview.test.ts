import { describe, expect, it } from "vitest"
import { reviewSongs } from "./importReview"

const song = (name: string) => ({ show: { name } as any })

describe("reviewSongs", () => {
    it("marks songs already in the library or twice in the folder, and never reuses an id", () => {
        const review = reviewSongs([song("Morning Hymn 2"), song("New One"), song("new one!")], { old: { name: "Morning Hymn" } } as any)
        expect(review.map((r) => r.duplicate)).toEqual([true, false, true])
        expect(review.map((r) => r.id)).not.toContain("old")
        expect(new Set(review.map((r) => r.id)).size).toBe(3)
    })
})
