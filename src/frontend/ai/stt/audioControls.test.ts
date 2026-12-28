import { describe, expect, it } from "vitest"
import { clampGainDb, dbToGain, evaluateMicTest, MIC_TEST_DURATION_MS } from "./audioControls"

describe("P1 #7: Audio gain & 20 s mic test helpers", () => {
    it("clamps gain dB to [-12, +18] and converts to linear Web Audio gain", () => {
        expect(clampGainDb(0)).toBe(0)
        expect(clampGainDb(-40)).toBe(-12)
        expect(clampGainDb(40)).toBe(18)
        expect(dbToGain(0)).toBeCloseTo(1, 5)
        expect(dbToGain(6)).toBeCloseTo(1.995, 2)
        expect(dbToGain(-6)).toBeCloseTo(0.501, 2)
    })

    it("evaluates 20 s mic test levels into good / quiet / clipping", () => {
        expect(MIC_TEST_DURATION_MS).toBe(20_000)
        expect(evaluateMicTest([0.0, 0.01, 0.02], false).verdict).toBe("quiet")
        expect(evaluateMicTest([0.1, 0.35, 0.55], false).verdict).toBe("good")
        expect(evaluateMicTest([0.2, 0.99], false).verdict).toBe("clipping")
        expect(evaluateMicTest([0.2, 0.4], true).verdict).toBe("clipping")
    })
})
