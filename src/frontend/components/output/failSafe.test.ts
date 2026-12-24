import { get } from "svelte/store"
import { describe, expect, it, vi } from "vitest"
import { blackoutActive, clampFadeMs, failSafeActive, failSafeCovers, isHeldCoverKey, publishBlackout, publishFailSafe, toggleBlackout, toggleFailSafe } from "./failSafe"

describe("fail-safe logo", () => {
    it("toggles on and back off", () => {
        failSafeActive.set(false)
        toggleFailSafe()
        expect(get(failSafeActive)).toBe(true)
        toggleFailSafe()
        expect(get(failSafeActive)).toBe(false)
    })

    it("clamps the fade to 0-3000 ms and falls back to 600", () => {
        expect(clampFadeMs(-50)).toBe(0)
        expect(clampFadeMs(99999)).toBe(3000)
        expect(clampFadeMs(250)).toBe(250)
        expect(clampFadeMs(undefined)).toBe(600)
        expect(clampFadeMs("abc")).toBe(600)
    })

    it("covers audience outputs only, never stage outputs", () => {
        expect(failSafeCovers(true, {})).toBe(true)
        expect(failSafeCovers(true, { stageOutput: "stage1" })).toBe(false)
        expect(failSafeCovers(false, {})).toBe(false)
    })

    it("publishes the current state, so a window opened while it is on gets covered", () => {
        const sendTo = vi.fn()
        failSafeActive.set(true)
        publishFailSafe(sendTo)
        expect(sendTo).toHaveBeenCalledWith(["FAIL_SAFE"], true)
        failSafeActive.set(false)
        publishFailSafe(sendTo)
        expect(sendTo).toHaveBeenLastCalledWith(["FAIL_SAFE"], false)
    })
})

describe("Black button", () => {
    it("goes black and back without touching the fail-safe, and publishes it", () => {
        failSafeActive.set(false)
        toggleBlackout()
        const sendTo = vi.fn()
        publishBlackout(sendTo)
        expect(sendTo).toHaveBeenCalledWith(["BLACKOUT"], true)
        toggleBlackout()
        expect(get(blackoutActive)).toBe(false)
        expect(get(failSafeActive)).toBe(false)
    })
})

describe("held cover keys", () => {
    it("ignores auto-repeat of F6 and F8 only", () => {
        expect(isHeldCoverKey({ key: "F6", repeat: true })).toBe(true)
        expect(isHeldCoverKey({ key: "F8", repeat: true })).toBe(true)
        expect(isHeldCoverKey({ key: "F6", repeat: false })).toBe(false)
        expect(isHeldCoverKey({ key: "ArrowRight", repeat: true })).toBe(false)
    })
})
