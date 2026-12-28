import { describe, expect, it, vi } from "vitest"
import { createVerseAutoClear, matchesNextVerseReading } from "./readingFollow"

describe("P1 #4: Follow the reading & auto-clear verse after delay", () => {
    it("advances to next verse when speaker reads >=4 consecutive words of verse+1", () => {
        const nextVerse = "For God did not send his Son into the world to condemn the world, but to save the world through him."
        expect(matchesNextVerseReading("and then he says for God did not send his Son", nextVerse)).toBe(true)
    })

    it("does not false-fire on unrelated speech or short overlap (0 wrong)", () => {
        const nextVerse = "For God did not send his Son into the world to condemn the world."
        expect(matchesNextVerseReading("thank you Lord for the world today amen", nextVerse)).toBe(false)
        expect(matchesNextVerseReading("for God", nextVerse)).toBe(false)
    })

    it("auto-clears verse after configured delay and cancels cleanly on reset", () => {
        vi.useFakeTimers()
        try {
            const ac = createVerseAutoClear()
            const onClear = vi.fn()
            ac.arm(15, onClear)
            vi.advanceTimersByTime(14_999)
            expect(onClear).not.toHaveBeenCalled()
            vi.advanceTimersByTime(1)
            expect(onClear).toHaveBeenCalledTimes(1)

            // Re-arm and cancel before expiry -> must not fire
            onClear.mockClear()
            ac.arm(10, onClear)
            ac.cancel()
            vi.advanceTimersByTime(20_000)
            expect(onClear).not.toHaveBeenCalled()
        } finally {
            vi.useRealTimers()
        }
    })
})
