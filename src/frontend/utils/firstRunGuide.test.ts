import { describe, expect, it } from "vitest"
import { FIRST_RUN_STEPS, FIRST_RUN_STORAGE_KEY, markFirstRunGuideDone, shouldShowFirstRunGuide } from "./firstRunGuide"

describe("First-Run 1-minute Guide", () => {
    it("ships 4 concise English steps and never opens while output is live", () => {
        expect(FIRST_RUN_STEPS).toHaveLength(4)
        expect(FIRST_RUN_STEPS.every((s) => s.title.length > 0 && s.body.length > 0 && s.tip.length > 0)).toBe(true)
        expect(FIRST_RUN_STEPS.every((s) => s.tip.startsWith("Tip:"))).toBe(true)
        expect(JSON.stringify(FIRST_RUN_STEPS)).not.toMatch(/\b(Taglish|kanta|pindutin|walang|gumagana|hindi|kailanman|pwede|buksan)\b/i)

        const mem = new Map<string, string>()
        const storage = {
            getItem: (k: string) => mem.get(k) ?? null,
            setItem: (k: string, v: string) => void mem.set(k, v)
        }

        expect(shouldShowFirstRunGuide(storage, true)).toBe(false)
        expect(shouldShowFirstRunGuide(storage, false)).toBe(true)

        markFirstRunGuideDone(storage)
        expect(mem.get(FIRST_RUN_STORAGE_KEY)).toBe("done")
        expect(shouldShowFirstRunGuide(storage, false)).toBe(false)
    })
})
