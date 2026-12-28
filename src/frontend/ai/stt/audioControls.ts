// P1 #7: Pure audio input helpers — gain dB conversion and 20 s microphone level test evaluation.

export const MIC_TEST_DURATION_MS = 20_000
export const MIN_GAIN_DB = -12
export const MAX_GAIN_DB = 18

export function clampGainDb(db: number): number {
    if (!Number.isFinite(db)) return 0
    return Math.min(MAX_GAIN_DB, Math.max(MIN_GAIN_DB, Math.round(db)))
}

export function dbToGain(db: number): number {
    return Math.pow(10, clampGainDb(db) / 20)
}

export interface MicTestSummary {
    verdict: "good" | "quiet" | "clipping"
    peak: number
    average: number
    message: string
}

export function evaluateMicTest(samples: number[], clipped: boolean): MicTestSummary {
    const valid = samples.filter((v) => Number.isFinite(v) && v >= 0)
    const peak = valid.length ? Math.max(...valid) : 0
    const average = valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : 0

    if (clipped || peak >= 0.98) {
        return { verdict: "clipping", peak, average, message: "Clipping detected — lower input gain or mixer send." }
    }
    if (peak < 0.04) {
        return { verdict: "quiet", peak, average, message: "Signal is very quiet — check mic cable or raise input gain." }
    }
    return { verdict: "good", peak, average, message: `Good level (peak ${Math.round(peak * 100)}%). Ready for preaching.` }
}
