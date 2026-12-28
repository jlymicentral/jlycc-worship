import { describe, expect, it } from "vitest"
import { toDetectFn } from "./autopilotCore"
import { detectReferences } from "./listenDetector"
import { createVoice } from "./voice"

describe("P1 #3: Verse N on active chapter + spoken next/previous slide", () => {
    it("resolves 'go to verse 16' and 'balik sa verse 17' on the active chapter without repeating the book", () => {
        const v = createVoice({ detect: toDetectFn(detectReferences) })
        // First establish active chapter (Ephesians 5)
        const h1 = v.hear("Let's read Ephesians chapter 5 verse 15", { at: 10_000, settled: true })
        expect(h1[0]).toMatchObject({ kind: "verse", reference: "Ephesians 5:15", suggest: false })

        // Now speak relative verse on same chapter
        const h2 = v.hear("go to verse 16", { at: 20_000, settled: true })
        expect(h2[0]).toMatchObject({ kind: "verse", reference: "Ephesians 5:16", suggest: false })

        // Taglish relative verse
        const h3 = v.hear("balik sa verse 17", { at: 30_000, settled: true })
        expect(h3[0]).toMatchObject({ kind: "verse", reference: "Ephesians 5:17", suggest: false })
    })

    it("ignores 'verse 16' when no active chapter has been heard (0 wrong auto-shown)", () => {
        const v = createVoice({ detect: toDetectFn(detectReferences) })
        expect(v.hear("go to verse 16", { at: 10_000, settled: true })).toEqual([])
    })

    it("detects spoken next slide / previous slide in English and Taglish", () => {
        const v = createVoice({ detect: toDetectFn(detectReferences) })
        expect(v.hear("next slide", { at: 10_000, settled: true })[0]).toEqual({ kind: "slide_step", dir: 1, suggest: false })
        expect(v.hear("previous slide", { at: 20_000, settled: true })[0]).toEqual({ kind: "slide_step", dir: -1, suggest: false })
        expect(v.hear("susunod na slide", { at: 30_000, settled: true })[0]).toEqual({ kind: "slide_step", dir: 1, suggest: false })
        expect(v.hear("nakaraang slide", { at: 40_000, settled: true })[0]).toEqual({ kind: "slide_step", dir: -1, suggest: false })
    })
})
