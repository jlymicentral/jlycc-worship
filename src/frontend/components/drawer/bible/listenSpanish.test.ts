import { get } from "svelte/store"
import { afterEach, describe, expect, it, vi } from "vitest"
import { toDetectFn } from "./autopilotCore"
import { BOOKS, detectionLanguage, detectReferences, sttLanguage } from "./listenDetector"
import { createVoice } from "./voice"

const hear = (text: string, language: "es" | "en-es" | "both" | "en" | "tl" = "es") => detectReferences(text, { language }).top?.reference
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "")

describe("Spanish references", () => {
    it("finds all 66 books by every Spanish name, with and without accents", () => {
        expect(BOOKS).toHaveLength(66)
        for (const book of BOOKS) {
            expect(book.es.length).toBeGreaterThan(0)
            for (const name of book.es) for (const said of [name, plain(name)]) for (const language of ["es", "en-es"] as const) expect(hear(`${said} capítulo uno versículo uno`, language), said).toBe(`${book.name} 1:1`)
        }
    })

    it.each([
        ["Juan capítulo tres versículo dieciséis", "John 3:16"],
        ["juan tres dieciseis", "John 3:16"],
        ["abran sus biblias en Romanos ocho veintiocho", "Romans 8:28"],
        ["Salmos ciento diecinueve versículo ciento cinco", "Psalms 119:105"],
        ["primera de Corintios capítulo trece versículos del cuatro al siete", "1 Corinthians 13:4-7"],
        ["segunda carta a los Corintios cinco diecisiete", "2 Corinthians 5:17"],
        ["primer libro de los Reyes tres nueve", "1 Kings 3:9"],
        ["1 Corintios 13:4", "1 Corinthians 13:4"],
        ["Génesis capítulo uno, el versículo uno", "Genesis 1:1"],
        ["Mateo veintiocho diecinueve a veinte", "Matthew 28:19-20"],
        ["Apocalipsis veintiuno versículo cuatro", "Revelation 21:4"],
        ["Isaías cuarenta y uno diez", "Isaiah 41:10"]
    ])("%s", (said, reference) => {
        expect(hear(said)).toBe(reference)
    })

    it("stays out of English and Tagalog modes", () => {
        for (const said of ["Romanos ocho veintiocho", "Juan capítulo tres versículo dieciséis", "Salmos veintitrés"]) for (const language of ["en", "tl", "both"] as const) expect(hear(said, language)).toBeUndefined()
    })

    it("en-es still hears English and Tagalog", () => {
        expect(hear("John chapter three verse sixteen", "en-es")).toBe("John 3:16")
        expect(hear("Roma kabanata walo talata dalawampu't walo", "en-es")).toBe(hear("Roma kabanata walo talata dalawampu't walo", "both"))
        expect(hear("Awit isang daan at labinsiyam talata 105", "en-es")).toBe("Psalms 119:105")
        expect(hear("John 3:16 through 18", "en-es")).toBe("John 3:16-18")
    })

    it("maps the choice to the engine and the live detector", () => {
        expect((["en", "tl", "both", "es", "en-es"] as const).map(sttLanguage)).toEqual([undefined, undefined, undefined, "es", "auto"])
        expect((["en", "tl", "both", "es", "en-es"] as const).map(detectionLanguage)).toEqual(["both", "both", "both", "es", "en-es"])
    })

    it("live voice path shows a spoken Spanish reference once the number is complete", () => {
        const voice = createVoice({
            detect: toDetectFn(detectReferences, undefined, () => "es")
        })
        const [hit] = voice.hear("vamos a Juan tres dieciséis", {
            at: 1000,
            settled: true
        })
        expect(hit).toMatchObject({
            kind: "verse",
            reference: "John 3:16",
            suggest: false
        })
        const open = createVoice({
            detect: toDetectFn(detectReferences, undefined, () => "es")
        })
        expect(open.hear("Juan tres treinta", { at: 1000, settled: true })[0]).toMatchObject({ reference: "John 3:30", hold: 900 })
    })
})

describe("saved Listen language", () => {
    afterEach(() => vi.unstubAllGlobals())

    async function load(saved: Record<string, string>) {
        vi.resetModules()
        vi.stubGlobal("localStorage", {
            getItem: (k: string) => saved[k] ?? null,
            setItem: (k: string, v: string) => (saved[k] = v)
        })
        return import("./listenStore")
    }

    // 0.9.6 saved nothing, so an upgraded profile starts like a fresh one
    it("starts on English + Tagalog and keeps the user's choice", async () => {
        const saved: Record<string, string> = {}
        const first = await load(saved)
        expect(get(first.listenStore).config.language).toBe("both")
        first.updateListenConfig({ language: "tl" })
        expect(get((await load(saved)).listenStore).config.language).toBe("tl")
        expect(get((await load({ listenLanguage: "en-es" })).listenStore).config.language).toBe("en-es")
    })
})
