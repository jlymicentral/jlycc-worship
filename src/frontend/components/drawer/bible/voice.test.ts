import fs from "node:fs"
import path from "node:path"
import { gunzipSync } from "node:zlib"
import { beforeAll, describe, expect, it } from "vitest"
import { toDetectFn } from "./autopilotCore"
import { detectReferences } from "./listenDetector"
import { createQuoteIndex, createVoice, type QuoteVerse } from "./voice"

const load = (name: string): QuoteVerse[] => {
    const bible = JSON.parse(gunzipSync(fs.readFileSync(path.resolve("public/bibles", name))).toString("utf8"))
    return bible.books.flatMap((b: any) => b.chapters.flatMap((c: any) => c.verses.map((v: any) => ({ book: b.number, chapter: c.number, verse: v.number, text: v.text || v.value }))))
}
let verses: QuoteVerse[] = []
beforeAll(() => (verses = [...load("kjv.json.gz"), ...load("adb1905.json.gz")]))

const make = () => createVoice({ detect: toDetectFn(detectReferences), quotes: createQuoteIndex(verses) })
// words arrive like committed stream fragments; the last one is marked as followed by silence
function say(voice: ReturnType<typeof make>, text: string, at = 1000, settle = true) {
    const words = text.split(" ")
    return words.flatMap((w, i) => voice.hear(w, { at: at + i * 250, settled: settle && i === words.length - 1 }))
}
const refs = (hits: any[]) => hits.filter((h) => h.kind === "verse" && !h.suggest && h.hold !== 900).map((h) => h.reference)

describe("spoken references", () => {
    it("fires once the number is complete, from word-by-word fragments", () => {
        expect(refs(say(make(), "John three verse sixteen"))).toEqual(["John 3:16"])
    })
    it("never shows the first half of a compound verse number", () => {
        const v = make()
        const early = say(v, "Romans chapter eight verse twenty", 1000, true)
        expect(early.every((h: any) => h.hold === 900)).toBe(true)
        expect(refs(say(v, "eight", 2800))).toEqual(["Romans 8:28"])
    })
    it("takes references back to back", () => {
        const v = make()
        const first = say(v, "Matthew eleven verse five", 1000)
        expect([...refs(first), ...refs(say(v, "Revelation two verse five", 3000))]).toEqual(["Matthew 11:5", "Revelation 2:5"])
    })
    it("keeps the next book when it is what closed the reference", () => {
        const v = make()
        say(v, "Matthew eleven verse four", 1000)
        const hits = say(v, "Revelation two verse five", 2400).filter((h: any) => !h.hold)
        expect(refs(hits)).toEqual(["Matthew 11:4", "Revelation 2:5"])
    })
    it("reads Tagalog numbers", () => {
        expect(refs(say(make(), "Juan tatlo labing-anim"))).toEqual(["John 3:16"])
    })
})

describe("heard in real sermons", () => {
    it("does not show John when the preacher said one John", () => {
        const hits = say(make(), "so I know one John chapter three verse sixteen")
        expect(hits).toMatchObject([{ reference: "1 John 3:16", suggest: true }])
        expect(refs(say(make(), "one Corinthians thirteen verse thirteen"))).toEqual(["1 Corinthians 13:13"])
    })
    it("only offers a bare verse one, because the engine can hear 'verse' as 'one'", () => {
        expect(say(make(), "one Corinthians thirteen one")).toMatchObject([{ reference: "1 Corinthians 13:1", suggest: true }])
        expect(say(make(), "Romans chapter eight verse one")).toMatchObject([{ reference: "Romans 8:1", suggest: false }])
    })
    it("waits after a teen, and only offers two numbers in a row after 'verse'", () => {
        const v = make()
        expect(say(v, "James chapter two verse twelve")).toMatchObject([{ reference: "James 2:12", hold: 450 }])
        expect(v.hear("twenty six", { at: 1300, settled: true })).toMatchObject([{ reference: "James 2:12", suggest: true }])
        expect(say(make(), "Romans eight verse twenty eight")).toMatchObject([{ reference: "Romans 8:28", suggest: false }])
    })
    it("only offers a plain John chapter one to five once a numbered John was spoken", () => {
        const v = make()
        expect(say(v, "John chapter three verse sixteen", 1000)).toMatchObject([{ suggest: false }])
        say(v, "first John chapter four verse seven", 100000)
        expect(say(v, "John chapter three verse seventeen", 900000)).toMatchObject([{ reference: "John 3:17", suggest: true }])
        expect(say(v, "John chapter eight verse twelve", 990000)).toMatchObject([{ reference: "John 8:12", suggest: false }])
    })
    it("waits for the rest of a number that can still become a teen", () => {
        const v = make()
        const first = say(v, "Romans chapter one verse seven")
        expect(first).toMatchObject([{ reference: "Romans 1:7", hold: 350 }])
        expect(v.hear("teen", { at: 3000, settled: true, glue: true })).toMatchObject([{ reference: "Romans 1:17", hold: 450 }])
    })
})

describe("quoted verse text", () => {
    it("finds the verse with no reference, in KJV and Ang Dating Biblia", () => {
        expect(refs(say(make(), "In the beginning God created the heaven and the earth"))).toEqual(["Genesis 1:1"])
        expect(refs(say(make(), "For God so loved the world that he gave his only begotten Son"))).toEqual(["John 3:16"])
        const tl = verses.filter((v) => v.book === 43 && v.chapter === 3 && v.verse === 16).pop()!
        expect(refs(say(make(), tl.text.split(" ").slice(0, 10).join(" ")))).toEqual(["John 3:16"])
    })
    it("shows nothing by itself for a phrase that is in many verses", () => {
        for (const t of ["and it came to pass after these things that", "verily verily I say unto you", "praise the Lord everybody are you happy this morning"]) expect(refs(say(make(), t))).toEqual([])
    })
})
describe("quotes and stumbles heard in real sermons", () => {
    it("only offers a quote that a parallel passage shares", () => {
        const hits = say(make(), "it took the cup after supper saying this cup is the new covenant")
        expect(refs(hits)).toEqual([])
    })
    it("only offers a reference said with the word verse twice", () => {
        expect(refs(say(make(), "John chapter one verse one verse twelve"))).toEqual([])
    })
})

describe("commands", () => {
    it("steps on next / previous verse said on its own", () => {
        expect(say(make(), "next verse")).toEqual([{ kind: "step", dir: 1, suggest: false }])
        expect(say(make(), "okay previous verse")).toEqual([{ kind: "step", dir: -1, suggest: false }])
        expect(say(make(), "susunod na talata")).toEqual([{ kind: "step", dir: 1, suggest: false }])
    })
    it("acts on the partial result, once", () => {
        const v = make()
        expect(v.peek("next verse", 1000)).toEqual([{ kind: "step", dir: 1, suggest: false }])
        expect(say(v, "next verse", 1100)).toEqual([])
    })
    it("steps as soon as the first half of the word is followed by silence", () => {
        expect(say(make(), "next ver")).toEqual([{ kind: "step", dir: 1, suggest: false }])
    })
    it("switches on the fragments the engine really sent for Tagalog", () => {
        const v = make()
        say(v, "previous ver", 1000)
        const parts: [string, boolean][] = [
            ["Can I", false],
            ["get", true],
            ["to", true],
            ["Gala", true]
        ]
        const hits = parts.flatMap(([text, settled], i) => v.hear(text, { at: 9000 + i * 300, settled }))
        expect(hits).toEqual([{ kind: "version", want: "tagalog", suggest: false }])
    })
    it("does not swallow the next sentence after acting on a partial result", () => {
        const v = make()
        v.peek("previous verse", 1000)
        say(v, "ver se", 1100)
        expect(say(v, "can I get to Galag", 5000)).toEqual([{ kind: "version", want: "tagalog", suggest: false }])
    })
    it("copes with a split word and a misheard Tagalog", () => {
        const v = make()
        say(v, "previous ve", 1000, false)
        expect(v.peek("rse", 1400)).toEqual([{ kind: "step", dir: -1, suggest: false }])
        expect(say(make(), "can I get to Galag")).toEqual([{ kind: "version", want: "tagalog", suggest: false }])
    })
    it("offers a doubtful quote once, not on every new word", () => {
        const hits = say(make(), "and it came to pass as we were saying that God is good all the time")
        expect(new Set(hits.map((h: any) => h.key)).size).toBe(hits.length)
    })
    it("only suggests when the words are part of a sentence", () => {
        expect(say(make(), "and we will see in the next verse")).toEqual([{ kind: "step", dir: 1, suggest: true }])
    })
    it("switches version", () => {
        expect(say(make(), "can I get the King James version")).toEqual([{ kind: "version", want: "kjv", suggest: false }])
        expect(say(make(), "sa Tagalog")).toEqual([{ kind: "version", want: "tagalog", suggest: false }])
        expect(say(make(), "can I get NLT")).toEqual([{ kind: "version", want: "nlt", suggest: false }])
        expect(say(make(), "in English please")).toEqual([{ kind: "version", want: "english", suggest: false }])
    })
})

describe("two numbers in ordinary talk (QA job 297)", () => {
    const talk = ["we have acts two three times a week", "in the first service john two three people got saved", "there were numbers two three of them", "mark one two three", "bilang isa dalawa tatlo", "the song one two"]
    it.each(talk)("only suggests: %s", (line) => {
        expect(refs(say(make(), line))).toEqual([])
    })
    it.each([
        ["John three sixteen", "John 3:16"],
        ["turn to John three sixteen", "John 3:16"],
        ["please open your bibles to Acts two thirty eight", "Acts 2:38"],
        ["in the book we read John chapter three verse sixteen", "John 3:16"],
        ["Juan tatlo labing anim", "John 3:16"]
    ])("still shows a spoken reference: %s", (line, ref) => {
        expect(refs(say(make(), line))).toEqual([ref])
    })
    it("a suggestion does not block the same verse said properly", () => {
        const v = make()
        say(v, "in the first service john two three people got saved", 1000)
        expect(refs(say(v, "John chapter two verse three", 20_000))).toEqual(["John 2:3"])
    })
})

describe("bare references in Auto mode (0.9.36)", () => {
    const shown = (text: string) => refs(say(make(), text))
    it.each([
        ["john 3 16", "John 3:16"],
        ["the bible says john 3 16", "John 3:16"],
        ["juan tres disiseis", "John 3:16"],
        ["sa juan tres disiseis", "John 3:16"],
        ["juan three sixteen", "John 3:16"],
        ["roma walo bente otso", "Romans 8:28"],
        ["john 3 16 for god so loved the world", "John 3:16"],
        ["john 3 16 says for god so loved", "John 3:16"],
        ["romans 8 28 and we know that all things", "Romans 8:28"],
        ["john 316", "John 3:16"],
        ["romans 828", "Romans 8:28"],
        ["juan 316", "John 3:16"],
        ["john 316 for god so loved the world", "John 3:16"],
        ["romans 8 28 revelation", "Romans 8:28"]
    ])("shows: %s", (line, ref) => {
        expect(shown(line)).toEqual([ref])
    })
    it.each(["mark 2 3 people came", "we saw john 3 times", "john 3 16 people came to church", "romans 3 4 people got saved", "juan tres disiseis katao ang dumating", "john 111", "john 399", "john 3 99", "john 3 16 acts of kindness", "romans 8 28 job well done"])("does not show: %s", (line) => {
        expect(shown(line)).toEqual([])
    })
    // QA 0936: names, Spanish-loan numbers, split numbers, common phrases that are also in the verse
    it.each([
        "call john 9 11",
        "kita tayo ni john 1 30",
        "i will see john 1 20",
        "text mo si john 5 30",
        "room john 2 20",
        "ang sabi ko kay john 2 20",
        "pumunta si lucas dos dies",
        "luke 120",
        "luke 1130",
        "john 1 10 in the world there are many",
        "john 3 17 into the world we go",
        "john 3 16 that he gave us a lot",
        "call john 316",
        "ang edad ni daniel isa dalawa",
        "mark 2 3 isa lang ang dumating",
        "mark 2 3 joe said hi",
        "mark 2 3 dan came late",
        "john 2024",
        "we started proverbs 2024",
        "exodus 2024"
    ])("never shows ordinary talk, word by word or as one fragment: %s", (line) => {
        // a held verse (verse 20, 30) still goes on screen later, so it counts
        const live = (hits: any[]) => hits.filter((h) => h.kind === "verse" && !h.suggest).map((h) => h.reference)
        expect(live(say(make(), line))).toEqual([])
        expect(live(make().hear(line, { at: 1000, settled: true }))).toEqual([])
    })
    it("never flashes 3:1 while the number is still coming", () => {
        const v = make()
        expect(say(v, "john 3 1", 1000, false)).toEqual([])
        expect(v.peek("16", 1800)).toEqual([])
        expect(refs(v.hear("6", { at: 2000, settled: true, glue: true }))).toEqual(["John 3:16"])
    })
    it("holds a lone last digit, so it can still grow", () => {
        expect(say(make(), "john 3 1")).toMatchObject([{ reference: "John 3:1", hold: 350 }])
    })
})
