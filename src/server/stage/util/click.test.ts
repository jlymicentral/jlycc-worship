import { afterEach, describe, expect, it, vi } from "vitest"
import { beatsOf, clampBeats, createClick, tapTempo } from "./click"

afterEach(() => vi.useRealTimers())

function fakeAudio() {
    const tones: { at: number; frequency: number }[] = []
    const audio = {
        currentTime: 0,
        destination: {},
        resume: async () => {},
        createGain: () => ({ gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: () => {} }),
        createOscillator: () => {
            const tone = { frequency: { value: 0 }, connect: (a: any) => a, start: (at: number) => tones.push({ at, frequency: tone.frequency.value }), stop() {} }
            return tone
        }
    }
    return { audio, tones }
}

describe("musician metronome", () => {
    it("places beats exactly on the audio clock and accents the first", () => {
        vi.useFakeTimers()
        const { audio, tones } = fakeAudio()
        const click = createClick(() => audio as any)
        click.set({ tempo: 120, beats: 3 })
        click.start()
        for (let i = 0; i < 50; i++) {
            audio.currentTime += 0.04
            vi.advanceTimersByTime(40)
        }
        expect(tones.slice(0, 4).map((a) => Math.round(a.at * 100) / 100)).toEqual([0.05, 0.55, 1.05, 1.55])
        expect(tones.slice(0, 4).map((a) => a.frequency)).toEqual([1600, 1000, 1000, 1600])
        click.stop()
    })
    it("keeps counting without sound while muted", () => {
        vi.useFakeTimers()
        const { audio, tones } = fakeAudio()
        const click = createClick(() => audio as any)
        click.set({ muted: true })
        click.start()
        audio.currentTime = 0.06
        expect([tones.length, click.now()]).toEqual([0, 0])
        click.stop()
    })
    it("reads tempo from taps and beats from a time signature", () => {
        let state = tapTempo([], 0)
        for (const at of [500, 1000, 1500]) state = tapTempo(state.taps, at)
        expect(state.tempo).toBe(120)
        expect(tapTempo(state.taps, 9000).tempo).toBe(0)
        expect([beatsOf("3/4"), beatsOf("6/8"), beatsOf("")]).toEqual([3, 6, 4])
    })
    it("clamps invalid beats values to an integer in 1..16 (QA #7)", () => {
        for (const bad of [-1, 0, -99, 0.4]) expect(clampBeats(bad)).toBe(1)
        expect(clampBeats(2.5)).toBe(2)
        expect(clampBeats(17)).toBe(16)
        expect(clampBeats(NaN)).toBe(4)
        expect(clampBeats("")).toBe(1) // Number("") === 0 -> clamped to 1
        expect(clampBeats(undefined)).toBe(4)
        for (const v of [-1, 2.5, 0, 99, NaN, undefined]) {
            expect(() => Array(clampBeats(v))).not.toThrow()
        }
    })
})
