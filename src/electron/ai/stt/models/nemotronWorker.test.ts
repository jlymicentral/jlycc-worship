import { describe, expect, it } from "vitest"
import { NemotronDriver } from "./nemotronWorker"

// fake sherpa: the hypothesis and its trailing silence are set by the test
function fakeSherpa(state: { text: string; blanks: number }) {
    return {
        OnlineRecognizer: class {
            createStream = () => ({ setOption() {}, acceptWaveform() {} })
            isReady = () => false
            decode() {}
            reset() {}
            getResult = () => ({ text: state.text, tokens: [], ys_probs: [], num_trailing_blanks: state.blanks })
        },
        Vad: class {
            acceptWaveform() {}
            isEmpty = () => true
            pop() {}
            isDetected = () => true
        }
    }
}

describe("last word of a spoken reference", () => {
    it("is committed after a quarter second of silence and marked settled", async () => {
        const state = { text: "John 3 16", blanks: 0 }
        const segments: any[] = []
        const driver = new NemotronDriver({ modelDir: "/x", sherpa: fakeSherpa(state), onSegment: (s) => segments.push(s), onError: () => {} })
        await driver.start()
        driver.pushAudio(new Uint8Array(3200))
        expect(segments.map((s) => s.text)).toEqual(["John 3"])
        expect(segments[0].settled).toBeUndefined()
        state.blanks = 3
        driver.pushAudio(new Uint8Array(3200))
        expect(segments[1]).toMatchObject({ text: "16", settled: true })
    })
})
