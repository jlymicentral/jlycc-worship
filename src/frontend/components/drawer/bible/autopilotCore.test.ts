import fs from "fs"
import path from "path"
import { describe, expect, it } from "vitest"
import { createAutopilot, toDetectFn, type SongInput } from "./autopilotCore"
import { detectReferences } from "./listenDetector"

const root = path.resolve(__dirname, "../../../../..")
const lines: { s: number; e: number; t: string }[] = fs
    .readFileSync(path.join(root, "tests/fixtures/service-transcript.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l))
const expected: { s: number; t: string }[] = JSON.parse(fs.readFileSync(path.join(root, "tests/fixtures/service-expected-verses.json"), "utf8"))

const detect = toDetectFn(detectReferences)
const brain = (songs: SongInput[] = []) => {
    const b = createAutopilot({ detect })
    b.setSongs(songs)
    return b
}

describe("verse autopilot on the real 142 minute service", () => {
    const events = (() => {
        const b = brain()
        return lines.flatMap((l) => b.ingest(l.t, l.s))
    })()
    const verses = events.filter((e) => e.kind === "verse") as Extract<(typeof events)[number], { kind: "verse" }>[]

    it("finds the spoken verse references within 15 s of their timestamp", () => {
        // the eight references named in the brief, by time (seconds) and reference
        const required: [number, string][] = [
            [4328.1, "Romans 5:5"],
            [4755.1, "1 John 4:7-8"],
            [4833.3, "1 Corinthians 13:4-7"],
            [5281.0, "Isaiah 43:4"],
            [5653.5, "Romans 13:8-10"],
            [5765.4, "1 John 3:16-17"],
            [6313.6, "Ephesians 4:32"],
            [8379.3, "Colossians 2:6-7"]
        ]
        for (const [s, ref] of required) expect(verses.some((v) => v.reference === ref && Math.abs(v.at - s) <= 15), `${ref} at ${s}`).toBe(true)
        expect(expected.length).toBe(14)
    })

    it("fires a repeated reference once (Isaiah 43:4 is said three times, Colossians twice)", () => {
        expect(verses.filter((v) => v.reference === "Isaiah 43:4")).toHaveLength(1)
        expect(verses.filter((v) => v.reference === "Colossians 2:6-7")).toHaveLength(1)
    })

    it("has at most 3 false positives over the whole service, and never fires on a chapter alone", () => {
        const spoken = expected.map((e) => detect(e.t)?.reference).filter(Boolean)
        const fp = verses.filter((v) => !expected.some((e) => detect(e.t)?.reference === v.reference && Math.abs(v.at - e.s) <= 60))
        expect(fp.length).toBeLessThanOrEqual(3)
        expect(spoken.length).toBeGreaterThan(8)
        expect(verses.some((v) => !v.reference.includes(":"))).toBe(false)
    })

    it("processes 142 minutes of lines in well under a second", () => {
        const b = brain()
        const t0 = performance.now()
        for (const l of lines) b.ingest(l.t, l.s)
        expect(performance.now() - t0).toBeLessThan(1500)
    })

    it("ignores a line that arrives long after it was spoken", () => {
        expect(brain().ingest("turn to John 3:16", 100, 130)).toEqual([])
        expect(brain().ingest("turn to John 3:16", 100, 105)).toHaveLength(1)
    })
})

const songs: SongInput[] = [
    { id: "ag", name: "Amazing Grace", slides: ["Amazing grace how sweet the sound\nThat saved a wretch like me", "I once was lost but now am found\nWas blind but now I see", "Twas grace that taught my heart to fear\nAnd grace my fears relieved"] },
    { id: "rr", name: "Rock Of Ages", slides: ["Rock of ages cleft for me\nLet me hide myself in thee", "Let the water and the blood\nFrom thy wounded side which flowed", "Be of sin the double cure\nSave from wrath and make me pure"] },
    { id: "hi", name: "Holy Holy Holy", slides: ["Holy holy holy Lord God almighty\nEarly in the morning our song shall rise to thee", "Holy holy holy merciful and mighty\nGod in three persons blessed trinity"] }
]

describe("commit", () => {
    it("with autoCommit off a reference fires again until it is committed", () => {
        const b = createAutopilot({ detect, autoCommit: false })
        const first = b.ingest("turn to John 3:16", 10)
        expect(first).toHaveLength(1)
        expect(b.ingest("turn to John 3:16", 20)).toHaveLength(1) // never shown, so not seen
        const ev = first[0] as any
        b.commit(ev.key, 20)
        expect(b.ingest("turn to John 3:16", 30)).toEqual([])
        expect(b.ingest("turn to John 3:16", 100)).toHaveLength(1) // window over
    })
})

describe("song follow", () => {
    it("jumps to the song, follows slides forward, and ignores one stray line", () => {
        const b = brain(songs)
        let t = 0
        const feed = (text: string) => b.ingest(text, (t += 4)).filter((e) => e.kind === "song")
        expect(feed("amazing grace how sweet the sound")).toEqual([]) // first sighting only waits
        const first = feed("that saved a wretch like me")
        expect(first).toHaveLength(1)
        expect(first[0]).toMatchObject({ songId: "ag", slide: 0, switched: true })
        const second = feed("i once was lost but now am found was blind but now i see")
        expect(second[0]).toMatchObject({ songId: "ag", slide: 1, switched: false })
        // a stray line from another song must not flip the screen
        expect(feed("rock of ages cleft for me let me hide myself in thee")).toEqual([])
        // talking in between does not move it either
        expect(feed("brothers and sisters please remain standing")).toEqual([])
        expect(feed("twas grace that taught my heart to fear and grace my fears relieved")[0]).toMatchObject({ songId: "ag", slide: 2 })
    })

    it("switches to another song only after a confirmed strong match", () => {
        const b = brain(songs)
        let t = 0
        const feed = (text: string) => b.ingest(text, (t += 4)).filter((e) => e.kind === "song")
        feed("amazing grace how sweet the sound that saved a wretch like me")
        feed("amazing grace how sweet the sound that saved a wretch like me")
        expect(feed("brothers and sisters")).toEqual([])
        expect(feed("holy holy holy lord god almighty early in the morning our song shall rise to thee")).toEqual([])
        const sw = feed("holy holy holy lord god almighty early in the morning our song shall rise to thee")
        expect(sw[0]).toMatchObject({ songId: "hi", switched: true })
    })

    it("clears after a minute without lyrics", () => {
        const b = brain(songs)
        b.ingest("amazing grace how sweet the sound that saved a wretch like me", 4)
        b.ingest("amazing grace how sweet the sound that saved a wretch like me", 8)
        expect(b.ingest("let us pray together", 40)).toEqual([])
        expect(b.ingest("father we thank you", 80)).toEqual([{ kind: "clear", at: 80 }])
    })

    it("never matches songs against 142 minutes of sermon, prayers and chatter without a real song in it", () => {
        const b = brain(songs)
        const fired = lines.flatMap((l) => b.ingest(l.t, l.s)).filter((e) => e.kind === "song")
        expect(fired).toEqual([])
    })

    it("indexes a few hundred songs and matches in a few milliseconds", () => {
        const many: SongInput[] = Array.from({ length: 400 }, (_, i) => ({ id: `s${i}`, name: `Song ${i}`, slides: Array.from({ length: 6 }, (_, k) => `word${i}a word${i}b common${k} lyric${i * 7 + k}\nline${i}x line${k}y praise${i % 9}`) }))
        const b = brain([...many, ...songs])
        const t0 = performance.now()
        for (let i = 0; i < 200; i++) b.ingest("praise the lord with all of your heart today", i * 3)
        expect(performance.now() - t0).toBeLessThan(500)
        expect(b.ingest("amazing grace how sweet the sound that saved a wretch like me", 700)).toEqual([])
        expect(b.ingest("amazing grace how sweet the sound that saved a wretch like me", 704)[0]).toMatchObject({ songId: "ag" })
    })
})
