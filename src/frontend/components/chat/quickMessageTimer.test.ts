import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { autoClearMs, createAutoClear, parseQuickMessages } from "./quickMessageTimer"

describe("quick message auto-clear", () => {
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    it("clears after the chosen time", () => {
        const clear = vi.fn()
        const timer = createAutoClear(clear)
        timer.start(autoClearMs("30s"))
        vi.advanceTimersByTime(29_999)
        expect(clear).not.toHaveBeenCalled()
        vi.advanceTimersByTime(1)
        expect(clear).toHaveBeenCalledTimes(1)
    })

    it("a new message resets the countdown", () => {
        const clear = vi.fn()
        const timer = createAutoClear(clear)
        timer.start(30_000)
        vi.advanceTimersByTime(20_000)
        timer.start(30_000)
        vi.advanceTimersByTime(20_000)
        expect(clear).not.toHaveBeenCalled()
        vi.advanceTimersByTime(10_000)
        expect(clear).toHaveBeenCalledTimes(1)
    })

    it("never means no timer, and cancel stops a pending one", () => {
        const clear = vi.fn()
        const timer = createAutoClear(clear)
        timer.start(autoClearMs("never"))
        timer.start(autoClearMs(undefined))
        vi.advanceTimersByTime(600_000)
        expect(clear).not.toHaveBeenCalled()
        timer.start(60_000)
        timer.cancel()
        vi.advanceTimersByTime(600_000)
        expect(clear).not.toHaveBeenCalled()
    })

    it("parses the editable list", () => {
        expect(parseQuickMessages(" Wrap up \n\n  Slow down\n")).toEqual(["Wrap up", "Slow down"])
    })
})
