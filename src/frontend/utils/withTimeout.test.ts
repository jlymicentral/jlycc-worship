import { describe, expect, it, vi } from "vitest"
import { withTimeout } from "./withTimeout"

describe("withTimeout", () => {
    it("gives up on a promise that never settles", async () => {
        vi.useFakeTimers()
        const done = vi.fn()
        void withTimeout(new Promise(() => {}), 5000).then(done)
        await vi.advanceTimersByTimeAsync(4999)
        expect(done).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(1)
        expect(done).toHaveBeenCalled()
        vi.useRealTimers()
    })

    it("passes the result on and swallows a failure", async () => {
        expect(await withTimeout(Promise.resolve("ok"), 1000)).toBe("ok")
        expect(await withTimeout(Promise.reject(new Error("offline")), 1000)).toBeUndefined()
    })
})
