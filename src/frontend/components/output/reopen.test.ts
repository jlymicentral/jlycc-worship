import { beforeEach, describe, expect, it, vi } from "vitest"
import { outputs, outputState } from "../../stores"
import { reopenOutputs } from "./reopen"

const restartOutputs = vi.hoisted(() => vi.fn())
const toggleOutputs = vi.hoisted(() => vi.fn())
vi.mock("../../utils/updateSettings", () => ({ restartOutputs }))
vi.mock("../helpers/output", () => ({ toggleOutputs }))

describe("reopen output windows", () => {
    beforeEach(() => {
        vi.useFakeTimers()
        vi.clearAllMocks()
        outputs.set({ a: { enabled: true }, b: { enabled: true }, ndi: { enabled: true, invisible: true }, off: { enabled: false } } as any)
    })

    it("restarts display windows only and shows again just the ones that were showing", () => {
        outputState.set([
            { id: "a", active: true },
            { id: "b", active: false }
        ] as any)
        reopenOutputs()
        expect(restartOutputs.mock.calls).toEqual([["a"], ["b"]])
        vi.runAllTimers()
        expect(toggleOutputs).toHaveBeenCalledWith(["a"], { state: true })
    })

    it("shows nothing when nothing was showing", () => {
        outputState.set([] as any)
        reopenOutputs()
        vi.runAllTimers()
        expect(toggleOutputs).not.toHaveBeenCalled()
    })
})
