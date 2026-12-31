import { describe, expect, it } from "vitest"
import { detectProgressiveHint, detectReferences, type ListenLanguage } from "./listenDetector"
import { createVoice } from "./voice"

const hear = (text: string, language: ListenLanguage = "both") => detectReferences(text, { language }).top?.reference

describe("Tagalog verse references", () => {
    it.each([
        ["Juan tres bersikulo disisais", "John 3:16"],
        ["Juan tres disisais", "John 3:16"],
        ["Juan ikatlong kabanata ikalabing anim na talata", "John 3:16"],
        ["sa ikatlong kabanata ng Juan, talata 16", "John 3:16"],
        ["sa Juan 3 ang talata ay 16", "John 3:16"],
        ["Juan 3 sa talatang 16", "John 3:16"],
        ["Juan 3, talatang labing-anim", "John 3:16"],
        ["Roma walo bente otso", "Romans 8:28"],
        ["Mga Awit dalawampu't tatlo talata uno", "Psalms 23:1"],
        ["Kawikaan tres singko", "Proverbs 3:5"],
        ["Filipos kwatro trese", "Philippians 4:13"],
        ["Santiago uno dos", "James 1:2"],
        ["Hebreo onse uno", "Hebrews 11:1"],
        ["Genesis uno uno", "Genesis 1:1"]
    ])("%s -> %s", (said, expected) => {
        for (const lang of ["both", "tl", "en-es"] as const) {
            expect(hear(said, lang), `${lang}: ${said}`).toBe(expected)
        }
    })

    it.each([
        ["Juan tres bente uno", "John 3:21"],
        ["Juan tres beinte uno", "John 3:21"],
        ["Juan tres bente y uno", "John 3:21"],
        ["Juan tres benteuno", "John 3:21"],
        ["Juan tres disiotso", "John 3:18"],
        ["Juan tres disisyete", "John 3:17"],
        ["Juan tres disinwebe", "John 3:19"],
        ["Juan tres disisays", "John 3:16"],
        ["Juan kuwatro bersikulong syete", "John 4:7"],
        ["Juan dyes berso nwebe", "John 10:9"],
        ["Juan dose katorse", "John 12:14"],
        ["Juan kinse trenta", "John 15:30"],
        ["Mga Awit kwarenta talata uno", "Psalms 40:1"],
        ["Mga Awit singkwenta talata uno", "Psalms 50:1"],
        ["Isaias kwarenta uno dyes", "Isaiah 41:10"],
        ["Isaias singkwenta tres singko", "Isaiah 53:5"],
        ["Juan ikaapat na kabanata ikalabing-anim na talata", "John 4:16"],
        ["Juan ika-4 na kabanata talatang 14", "John 4:14"],
        ["kabanata 3 ng Juan talata 16", "John 3:16"],
        ["Juan kabanatang 3 bersikulong 16", "John 3:16"],
        ["Juan 3 talatang ikalabing-anim", "John 3:16"],
        ["Juan pang-apat na kabanata talata 1", "John 4:1"]
    ])("loan/ordinal/marker variant: %s -> %s", (said, expected) => {
        expect(hear(said, "tl")).toBe(expected)
        expect(hear(said, "both")).toBe(expected)
    })

    it("keeps Filipino Spanish-loan numbers out of English-only mode", () => {
        expect(hear("Juan tres disisais", "en")).toBeUndefined()
        expect(hear("Roma walo bente otso", "en")).toBeUndefined()
        expect(hear("Kawikaan tres singko", "en")).toBeUndefined()
        expect(hear("Genesis uno uno", "en")).toBeUndefined()
    })

    it("surfaces progressive hints with Tagalog loan numbers", () => {
        expect(detectProgressiveHint("Juan tres disisais", "tl")).toMatchObject({
            book: "John",
            chapter: 3,
            verse: 16
        })
    })

    it("keeps Tagalog bare-number loan hits uncertain and never auto-shown", () => {
        for (const said of ["Juan tres disisais", "buksan natin ang Juan tres disisais", "Roma walo bente otso"]) {
            const top = detectReferences(said, { language: "both" }).top
            expect(top, said).toBeTruthy()
            expect(top!.confidence, said).toBeLessThan(0.8)
        }
        // With a verse marker it stays certain
        expect(detectReferences("Juan tres bersikulo disisais", { language: "both" }).top!.confidence).toBeGreaterThanOrEqual(0.8)

        // voice.ts must only suggest (never auto-show) bare-number Tagalog loan forms
        const voice = createVoice({ detect: (text) => detectReferences(text, { language: "both" }).top })
        const hits = voice.hear("Juan tres disisais", { at: 1000, settled: true })
        expect(hits).toHaveLength(1)
        expect(hits[0]).toMatchObject({ kind: "verse", reference: "John 3:16", suggest: true })
    })

    it.each([
        "may tres anak si Juan",
        "uno dos tres mic test",
        "si Juan ay dalawampu't tatlong taong gulang",
        "Juan, alas tres ng hapon",
        "Juan alas tres bente",
        "Juan 3:15 pm",
        "Juan 3 15 ng hapon",
        "Juan, 300 pesos",
        "Juan 3 50 pesos",
        "Juan tres bente pesos",
        "Juan 3:16 php",
        "Juan, May 3, 2026",
        "sa bahay ng Juan",
        "Juan, isa sa labing dalawa",
        "Juan isa sa labindalawa",
        "Mateo isa sa labindalawa",
        "Santiago isa sa labindalawa",
        "Juan isa sa sampu",
        "Juan dalawa sa tatlo",
        "Juan 3 sa 16"
    ])("negative (no verse): %s", (said) => {
        expect(hear(said, "both")).toBeUndefined()
        expect(hear(said, "tl")).toBeUndefined()
        expect(hear(said, "en-es")).toBeUndefined()
    })

    it("keeps en and es modes unchanged for bare confidence and trailing am/pm/money", () => {
        expect(detectReferences("turn to John 3 16", { language: "en" }).top?.confidence).toBe(0.8)
        expect(detectReferences("Romans 8 28 am", { language: "en" }).top?.reference).toBe("Romans 8:28")
        expect(detectReferences("Psalm 23 1 pm", { language: "en" }).top?.reference).toBe("Psalms 23:1")
        expect(detectReferences("Juan tres dieciseis", { language: "es" }).top?.reference).toBe("John 3:16")
    })
})
