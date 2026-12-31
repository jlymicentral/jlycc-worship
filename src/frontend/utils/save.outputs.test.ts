import { get } from "svelte/store"
import { beforeEach, describe, expect, it, vi } from "vitest"

const sendMainMock = vi.fn()

vi.mock("../IPC/main", () => ({ sendMain: (...args: any[]) => sendMainMock(...args) }))
vi.mock("../audio/audioProcessor", () => ({}))
vi.mock("../audio/audioAnalyser", () => ({}))
vi.mock("../audio/audioChannelRecorder", () => ({ stopAllChannelRecordings: vi.fn() }))
vi.mock("../components/actions/actions", () => ({ customActionActivation: vi.fn() }))
vi.mock("../components/context/menuClick", () => ({}))
vi.mock("../components/drawer/live/recorder", () => ({ stopMediaRecorder: vi.fn() }))
vi.mock("../components/drawer/pages/interactions", () => ({ stopAllInteractions: vi.fn() }))
vi.mock("../components/helpers/output", () => ({ isOutCleared: vi.fn(() => true), updateSyncedOutputs: vi.fn() }))
vi.mock("./common", () => ({ newToast: vi.fn(), setStatus: vi.fn(), startAutosave: vi.fn() }))
vi.mock("./popup", () => ({}))
vi.mock("./startup", () => ({}))
vi.mock("./listeners", () => ({}))

import { outputs } from "../stores"
import { save, saveComplete } from "./save"

describe("save() output sanitization", () => {
    beforeEach(() => {
        sendMainMock.mockReset()
        outputs.set({
            main: {
                id: "main",
                name: "Main",
                enabled: true,
                active: true,
                out: {
                    slide: {
                        id: "temp",
                        tempItems: [{ lines: [{ text: [{ value: "For God so loved the world" }] }] }]
                    }
                },
                webrtcData: { streaming: true },
                rtmpData: { streaming: true }
            } as any
        })
    })

    it("strips out from saved SETTINGS.outputs without mutating the live store", async () => {
        const promise = save(false, { autosave: true })
        expect(sendMainMock).toHaveBeenCalledTimes(1)
        const [, payload] = sendMainMock.mock.calls[0]
        saveComplete({ closeWhenFinished: false, customTriggers: { autosave: true } })
        await promise

        expect(payload.SETTINGS.outputs.main.out).toBeUndefined()
        expect("out" in payload.SETTINGS.outputs.main).toBe(false)
        expect(payload.SETTINGS.outputs.main.webrtcData.streaming).toBe(false)
        expect(payload.SETTINGS.outputs.main.rtmpData.streaming).toBe(false)
        // live output stays intact so active projection is unaffected
        expect(get(outputs).main.out?.slide?.id).toBe("temp")
    })
})
