import { get } from "svelte/store"
import { describe, expect, it } from "vitest"
import { clampFadeMs, failSafeActive, failSafeCovers, toggleFailSafe } from "./failSafe"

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
})
