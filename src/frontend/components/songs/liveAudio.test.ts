import { afterEach, describe, expect, it, vi } from "vitest"
import { LIVE_VOLUME, liveAudio } from "./liveAudio"

vi.mock("../../IPC/main", () => ({ requestMain: vi.fn() }))

describe("reference audio", () => {
    afterEach(() => void vi.useRealTimers())

    it("is low while live, can be raised, and stops when closed", async () => {
        vi.useFakeTimers()
        let live = false
        const player = { volume: 1, pause: vi.fn() }
        const stop = liveAudio(player, async () => live)
        await vi.advanceTimersByTimeAsync(600)
        expect(player.volume).toBe(1)

        live = true
        await vi.advanceTimersByTimeAsync(600)
        expect(player.volume).toBe(LIVE_VOLUME)

        player.volume = 0.6
        await vi.advanceTimersByTimeAsync(2000)
        expect(player.volume).toBe(0.6)

        stop()
        expect(player.pause).toHaveBeenCalled()
    })
})
