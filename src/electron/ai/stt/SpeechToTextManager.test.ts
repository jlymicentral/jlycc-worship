import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { sendToMainMock, geminiInstances, nemotronInstances } = vi.hoisted(() => ({
    sendToMainMock: vi.fn(),
    geminiInstances: [] as any[],
    nemotronInstances: [] as any[]
}))

vi.mock("../../IPC/main", () => ({ sendToMain: sendToMainMock }))
vi.mock("../setup/aiKeys", () => ({ getGeminiSttKey: vi.fn(() => "test-key") }))
vi.mock("../setup/LocalModelManager", () => ({
    LocalModelManager: { getStatus: vi.fn(async () => ({ ready: true })) }
}))
vi.mock("./models/GeminiLiveTranscriber", () => ({
    GeminiLiveTranscriber: class {
        start = vi.fn(async () => {})
        stop = vi.fn(async () => {})
        pushAudio = vi.fn()
        constructor(
            public opts: any,
            public onSegment: any,
            public onError: (msg: string) => void,
            public onInterim: any
        ) {
            geminiInstances.push(this)
        }
    }
}))
vi.mock("./models/NemotronTranscriber", () => ({
    NemotronTranscriber: class {
        start = vi.fn(async () => {})
        stop = vi.fn(async () => {})
        pushAudio = vi.fn()
        constructor(
            public opts: any,
            public onSegment: any,
            public onError: any,
            public onInterim: any
        ) {
            nemotronInstances.push(this)
        }
    }
}))

import { SpeechToText } from "./SpeechToTextManager"

beforeEach(() => {
    sendToMainMock.mockClear()
    geminiInstances.length = 0
    nemotronInstances.length = 0
})

afterEach(async () => {
    SpeechToText.stop()
    await new Promise((r) => setTimeout(r, 10))
})

describe("SpeechToTextManager Gemini Live error fallback (J-mw-141 #3)", () => {
    it("promotes the already-running parallel Nemotron engine on Gemini Live error without stopping or cold-restarting it", async () => {
        const res = await SpeechToText.listen("gemini-live", {})
        expect(res.started).toBe(true)
        expect(geminiInstances).toHaveLength(1)
        expect(nemotronInstances).toHaveLength(1)

        const gemini = geminiInstances[0]
        const warmNemotron = nemotronInstances[0]

        // Trigger a runtime Gemini Live error
        gemini.onError("socket dropped")
        await new Promise((r) => setTimeout(r, 20))

        // Failed Gemini stopped, warm Nemotron NOT stopped and NOT cold-restarted
        expect(gemini.stop).toHaveBeenCalledTimes(1)
        expect(warmNemotron.stop).not.toHaveBeenCalled()
        expect(nemotronInstances).toHaveLength(1)
        expect(SpeechToText.transcriberEngine).toBe(warmNemotron)
    })

    it("does not revive Nemotron if SpeechToText.stop() is called while Gemini Live error fallback is in flight", async () => {
        const res = await SpeechToText.listen("gemini-live", {})
        expect(res.started).toBe(true)
        const gemini = geminiInstances[0]
        const warmNemotron = nemotronInstances[0]

        // Delay failed gemini.stop() so user stop() arrives mid-fallback
        let resolveStop!: () => void
        gemini.stop = vi.fn(() => new Promise<void>((r) => (resolveStop = r)))

        gemini.onError("socket dropped")
        // User clicks Stop while fallback is awaiting failed.stop()
        SpeechToText.stop()
        resolveStop()
        await new Promise((r) => setTimeout(r, 20))

        expect(warmNemotron.stop).toHaveBeenCalledTimes(1)
        expect(nemotronInstances).toHaveLength(1)
        expect(SpeechToText.transcriberEngine).toBeNull()
    })
})
