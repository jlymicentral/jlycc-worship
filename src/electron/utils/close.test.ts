import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({ ping: () => Promise.resolve(true) as Promise<boolean>, saving: false, exit: vi.fn(), quit: vi.fn(), send: vi.fn() }))
vi.mock("electron", () => ({ app: { exit: state.exit, quit: state.quit }, ipcMain: { removeAllListeners: vi.fn() }, powerSaveBlocker: { stop: vi.fn() } }))
vi.mock("..", () => ({
    mainWindow: { isDestroyed: () => false, removeAllListeners: vi.fn(), webContents: { executeJavaScript: () => state.ping() } },
    powerSaveBlockerId: null,
    resetMainWindow: vi.fn()
}))
vi.mock("../IPC/main", () => ({ sendMain: state.send, sendToMain: vi.fn() }))
vi.mock("../data/save", () => ({ isSaveRunning: () => state.saving }))
vi.mock("../capture/StreamReceiverHost", () => ({ StreamReceiverHost: { stop: vi.fn() } }))
vi.mock("../ndi/NdiReceiver", () => ({ NdiReceiver: { stopReceiversNDI: vi.fn() } }))
vi.mock("../output/OutputHelper", () => ({ OutputHelper: { Lifecycle: { closeAllOutputs: vi.fn() } } }))
vi.mock("../streaming/RtmpStreamer", () => ({ RtmpStreamer: { stopAll: vi.fn() } }))
vi.mock("./api", () => ({ stopApiListener: vi.fn() }))
vi.mock("./midi", () => ({ stopMidi: vi.fn() }))
vi.mock("../ai/stt/SpeechToTextManager", () => ({ SpeechToText: { stop: vi.fn() } }))
vi.mock("../audio/nowPlaying", () => ({ unsetPlayingAudio: vi.fn() }))
vi.mock("../updater", () => ({ quitAndInstallIfRequested: () => Promise.resolve(false) }))

const hung = () => new Promise<boolean>(() => {})
const event = () => ({ preventDefault: vi.fn() }) as any

beforeEach(() => {
    vi.useFakeTimers()
    vi.resetModules()
    state.saving = false
    state.exit.mockClear()
    state.send.mockClear()
})
afterEach(() => vi.useRealTimers())

describe("quitting", () => {
    it("leaves a window that answers alone, however long it takes", async () => {
        state.ping = () => Promise.resolve(true)
        const { callClose } = await import("./close")
        callClose(event())
        await vi.advanceTimersByTimeAsync(3_600_000)
        expect(state.exit).not.toHaveBeenCalled()
    })

    it("forces the exit when the window does not answer the ping", async () => {
        state.ping = hung
        const { saveAndClose } = await import("./close")
        saveAndClose()
        await vi.advanceTimersByTimeAsync(9000)
        expect(state.exit).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(8000)
        expect(state.exit).toHaveBeenCalled()
    })

    it("does not force the exit while a save is being written", async () => {
        state.ping = hung
        state.saving = true
        const { callClose } = await import("./close")
        callClose(event())
        await vi.advanceTimersByTimeAsync(60_000)
        expect(state.exit).not.toHaveBeenCalled()
        state.saving = false
        await vi.advanceTimersByTimeAsync(20_000)
        expect(state.exit).toHaveBeenCalled()
    })

    it("asks the window again on a second Quit", async () => {
        state.ping = () => Promise.resolve(true)
        const { callClose } = await import("./close")
        callClose(event())
        await vi.advanceTimersByTimeAsync(100)
        const second = event()
        callClose(second)
        expect(second.preventDefault).toHaveBeenCalled()
        expect(state.send).toHaveBeenCalledTimes(2)
    })
})
