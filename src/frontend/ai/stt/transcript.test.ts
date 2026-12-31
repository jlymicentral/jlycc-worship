import { beforeEach, describe, expect, it, vi } from "vitest"

const search = vi.hoisted(() => vi.fn())
vi.mock("../manager/AiManager", () => ({ AiManager: { processSTTChunk: search } }))
vi.mock("../../components/drawer/bible/autopilot", () => ({ autopilotIngest: vi.fn(), autopilotPeek: vi.fn() }))
vi.mock("../../components/drawer/bible/liveSermon", () => ({ recordLiveTranscript: vi.fn() }))
vi.mock("../../utils/common", () => ({ newToast: vi.fn() }))
vi.mock("../../stores", async () => {
    const { writable } = await import("svelte/store")
    return { ai: writable({ enabled: true }), sttTranscript: writable({ finalized: "", unprocessed: "" }) }
})

import { Transcript } from "./transcript"

const say = (text: string, extra: object = {}) => Transcript.push({ text, startMs: 1, ...extra })
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => search.mockReset())

describe("scripture search from speech", () => {
    it("waits for a finished sentence or a pause", async () => {
        say("turn with me", { interim: true })
        say("turn with me to")
        await tick()
        expect(search).not.toHaveBeenCalled()

        say("John three sixteen.")
        await tick()
        say("and Romans eight", { utteranceEnd: true })
        await tick()
        expect(search).toHaveBeenCalledTimes(2)
    })

    it("runs one search at a time and only the newest after it", async () => {
        let finish = () => {}
        search.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)))
        say("first line.")
        say("second line.")
        say("third line.")
        await tick()
        expect(search).toHaveBeenCalledTimes(1)

        finish()
        await tick()
        expect(search).toHaveBeenCalledTimes(2)
        expect(search.mock.calls[1][0].chunkWithOverlap).toContain("second line. third line.")
    })
})
