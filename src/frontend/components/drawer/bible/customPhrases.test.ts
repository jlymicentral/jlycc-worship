import { describe, expect, it } from "vitest"
import { toDetectFn } from "./autopilotCore"
import { detectReferences } from "./listenDetector"
import { createVoice } from "./voice"

describe("P2 #10: Custom voice phrases", () => {
    it("recognizes custom comma-separated phrases for verse and slide steps", () => {
        const voice = createVoice({
            detect: toDetectFn(detectReferences),
            customPhrases: {
                nextVerse: "keep reading, tuloy pa",
                prevVerse: "go back one",
                nextSlide: "advance deck, susunod na punto",
                prevSlide: "previous point"
            }
        })

        const h1 = voice.hear("tuloy pa", { at: 1000, settled: true })
        expect(h1).toEqual([{ kind: "step", dir: 1, suggest: false }])

        const h2 = voice.hear("go back one", { at: 5000, settled: true })
        expect(h2).toEqual([{ kind: "step", dir: -1, suggest: false }])

        const h3 = voice.hear("advance deck", { at: 10_000, settled: true })
        expect(h3).toEqual([{ kind: "slide_step", dir: 1, suggest: false }])

        const h4 = voice.hear("previous point", { at: 15_000, settled: true })
        expect(h4).toEqual([{ kind: "slide_step", dir: -1, suggest: false }])
    })

    it("ignores overly short single-word custom phrases (<5 chars) to prevent false triggers", () => {
        const voice = createVoice({
            detect: toDetectFn(detectReferences),
            customPhrases: { nextVerse: "go, on" }
        })
        expect(voice.hear("go", { at: 1000, settled: true })).toEqual([])
        expect(voice.hear("on", { at: 5000, settled: true })).toEqual([])
    })
})
