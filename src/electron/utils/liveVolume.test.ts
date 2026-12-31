import { afterEach, describe, expect, it, vi } from "vitest"
import { keepLowWhileLive, LIVE_VOLUME } from "./liveVolume"

function page(players: number) {
    const scripts: string[] = []
    const contents: any = {
        muted: false,
        scripts,
        events: {} as Record<string, () => void>,
        isDestroyed: () => false,
        on: (name: string, fn: () => void) => (contents.events[name] = fn),
        setAudioMuted: (value: boolean) => (contents.muted = value),
        mainFrame: { framesInSubtree: [{ executeJavaScript: async (script: string) => (scripts.push(script), players) }] }
    }
    return contents
}

describe("page audio while live", () => {
    afterEach(() => void vi.useRealTimers())

    it("starts low when live and leaves it alone when not", async () => {
        const live = page(1)
        const stop = keepLowWhileLive(live, () => true)
        live.events["media-started-playing"]()
        await vi.waitFor(() => expect(live.muted).toBe(false))
        expect(live.scripts[0]).toContain(`volume = ${LIVE_VOLUME / 100}`)
        stop()

        const offAir = page(1)
        keepLowWhileLive(offAir, () => false)()
        offAir.events["media-started-playing"]()
        expect(offAir.scripts).toHaveLength(0)
    })

    it("lowers when the app becomes live, and mutes what it cannot lower", async () => {
        vi.useFakeTimers()
        let on = false
        const contents = page(0)
        const stop = keepLowWhileLive(contents, () => on)
        on = true
        await vi.advanceTimersByTimeAsync(2000)
        expect(contents.scripts).toHaveLength(1)
        expect(contents.muted).toBe(true)
        stop()
    })
})
