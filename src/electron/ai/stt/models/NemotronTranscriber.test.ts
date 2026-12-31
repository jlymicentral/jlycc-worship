import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("../../setup/LocalModelManager", () => ({ LocalModelManager: { getModelDir: () => "/model", getEngineDir: () => "/engine" } }))
vi.mock("../../setup/models/nemotron", () => ({ NemotronSetupManager: {} }))
vi.mock("../../setup/sherpa-onnx", () => ({ isSherpaRuntimeReady: () => true, ensureSherpaRuntime: vi.fn(), getSherpaWorkerEnv: () => ({}) }))

import { NemotronTranscriber } from "./NemotronTranscriber"

afterEach(() => vi.useRealTimers())

describe("NemotronTranscriber", () => {
    // outside Electron the decode process cannot be started, the same as one that never gets ready
    it("fails with a message instead of decoding in the main process", async () => {
        const engine = new NemotronTranscriber({} as any, vi.fn(), vi.fn())
        await expect(engine.start()).rejects.toThrow("did not load in time")
        expect(engine.pushAudio(new Uint8Array(2))).toBe(false)
    })
})
