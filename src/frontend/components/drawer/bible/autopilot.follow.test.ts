// synthetic 3-song follow replay + safety checks on the real autopilot brain/runtime.
import { get } from "svelte/store"
import { beforeEach, describe, expect, it, vi } from "vitest"
const shown: string[] = []
vi.mock("./bibleFast", () => ({ bibleFastEnter: vi.fn(async (ref: string) => void shown.push(ref)), bibleFastAllVerses: vi.fn(async () => null) }))
vi.mock("../../actions/apiHelper", () => ({ selectSlideByIndex: vi.fn(async (d: any) => void shown.push(d.showId + "#" + d.index)) }))
vi.mock("../../output/clear", () => ({ clearAll: vi.fn(() => void shown.push("CLEAR")) }))
vi.mock("../../helpers/setShow", () => ({ loadShows: vi.fn(async () => {}) }))
vi.mock("../../helpers/shows", () => ({ _show: () => ({ layouts: () => ({ ref: () => [[]] }) }) }))
vi.mock("../../../utils/common", () => ({ newToast: vi.fn() }))
import { createAutopilot, toDetectFn } from "./autopilotCore"
import { detectReferences } from "./listenDetector"
import * as ap from "./autopilot"
import { failSafeActive } from "../../output/failSafe"

const SONGS = [
    { id: "grace", name: "Amazing Grace", slides: ["Amazing grace how sweet the sound\nThat saved a wretch like me", "I once was lost but now am found\nWas blind but now I see", "Twas grace that taught my heart to fear\nAnd grace my fears relieved", "How precious did that grace appear\nThe hour I first believed"] },
    { id: "holy", name: "Holy Holy Holy", slides: ["Holy holy holy Lord God Almighty\nEarly in the morning our song shall rise to thee", "Holy holy holy merciful and mighty\nGod in three persons blessed Trinity", "Holy holy holy though the darkness hide thee\nThough the eye of sinful man thy glory may not see"] },
    { id: "assure", name: "Blessed Assurance", slides: ["Blessed assurance Jesus is mine\nOh what a foretaste of glory divine", "Heir of salvation purchase of God\nBorn of his spirit washed in his blood", "This is my story this is my song\nPraising my Saviour all the day long"] },
]
// sung lines, whisper-style (lower case, small garble), with talk and noise between songs
const SCRIPT: [number, string][] = [
    [0, "good morning church let us stand and worship"],
    [5, "amazing grace how sweet the sound"], [9, "that saved a wretch like me"],
    [14, "i once was lost but now am found"], [18, "was blind but now i see"],
    [23, "twas grace that taught my heart to fear"], [27, "and grace my fears relieved"],
    [31, "uh"], [33, "mmm la la"], [35, "grace grace"], // low confidence: must stay put
    [38, "how precious did that grace appear"], [42, "the hour i first believed"],
    [50, "amen you may be seated let us pray for the offering"],
    [60, "holy holy holy lord god almighty"], [65, "early in the morning our song shall rise to thee"],
    [70, "holy holy holy merciful and mighty"], [74, "god in three persons blessed trinity"],
    [79, "holy holy holy though the darkness hide thee"], [84, "though the eye of sinful man thy glory may not see"],
    [90, "blessed assurance jesus is mine"], [94, "oh what a foretaste of glory divine"],
    [99, "this is my story this is my song"], [103, "praising my saviour all the day long"],
    [107, "this is my story this is my song"], [111, "praising my saviour all the day long"],
    [180, "turn with me to John 3 16"],
]

describe("QA song follow replay (3 songs)", () => {
    it("follows, switches, never flickers, clears after idle", () => {
        const brain = createAutopilot({ detect: toDetectFn(detectReferences) })
        brain.setSongs(SONGS)
        const ev: any[] = []
        for (const [t, line] of SCRIPT) for (const e of brain.ingest(line, t)) ev.push({ t, line, ...(e.kind === "song" ? { song: e.songId, slide: e.slide } : e.kind === "verse" ? { verse: e.reference } : { clear: true }) })
        const songs = ev.filter((e) => e.song)
        // every song reached, in order, no going back to an earlier song
        const order = songs.map((e) => e.song).filter((s, i, a) => s !== a[i - 1])
        expect(order).toEqual(["grace", "holy", "assure"])
        // no flicker: no event on the low-confidence lines
        expect(ev.filter((e) => e.t >= 31 && e.t <= 35)).toEqual([])
        // no event on the talk lines
        expect(ev.filter((e) => e.t === 0 || e.t === 50)).toEqual([])
        // slides only move forward inside a song except the repeated chorus
        expect(songs.filter((e) => e.song === "grace").map((e) => e.slide)).toEqual([0, 1, 2, 3].filter((s) => songs.some((e) => e.song === "grace" && e.slide === s)))
        expect(new Set(songs.filter((e) => e.song === "grace").map((e) => e.slide)).size).toBeGreaterThanOrEqual(3)
        // idle 60 s after the last lyric = clear, then the verse
        expect(ev.some((e) => e.clear && e.t === 180)).toBe(true)
        expect(ev.some((e) => e.verse === "John 3:16")).toBe(true)
    })

    it("a single garbled line from another song does not flip the screen", () => {
        const brain = createAutopilot({ detect: () => null })
        brain.setSongs(SONGS)
        const ev: any[] = []
        for (const [t, l] of [[0, "amazing grace how sweet the sound"], [4, "that saved a wretch like me"], [8, "i once was lost but now am found"], [12, "holy holy holy lord god almighty"], [16, "was blind but now i see"]] as [number, string][]) ev.push(...brain.ingest(l, t))
        expect(ev.filter((e: any) => e.kind === "song" && e.songId !== "grace")).toEqual([])
    })
})

describe("QA safety on the runtime", () => {
    beforeEach(() => {
        shown.length = 0
        failSafeActive.set(false)
        ap.setAutopilotMode("off")
        ap.autopilotPausedUntil.set(0)
    })
    it("default mode is off and off does nothing", () => {
        expect(get(ap.autopilotMode)).toBe("off")
        ap.autopilotIngest("turn to John 3 16")
        expect(shown).toEqual([])
    })
    it("fail-safe blocks auto, and blocks an accepted suggestion", async () => {
        ap.setAutopilotMode("auto")
        failSafeActive.set(true)
        ap.autopilotIngest("Romans chapter 5 verse 8", 1000)
        await new Promise((r) => setTimeout(r, 10))
        expect(shown).toEqual([])
        ap.setAutopilotMode("suggest")
        failSafeActive.set(false)
        ap.autopilotIngest("Ephesians 4 verse 32", 2000)
        await new Promise((r) => setTimeout(r, 10))
        expect(get(ap.autopilotSuggestion)?.label).toMatch(/Ephesians 4:32/)
        failSafeActive.set(true)
        await ap.acceptSuggestion()
        expect(shown).toEqual([])
    })
    it("manual pause 30 s, then works; undo clears", async () => {
        ap.setAutopilotMode("auto")
        const now = Date.now()
        ap.pauseForManualAction(now)
        ap.autopilotIngest("Isaiah chapter 43 verse 4", now / 1000)
        await new Promise((r) => setTimeout(r, 10))
        expect(shown).toEqual([])
        ap.autopilotPausedUntil.set(0)
        ap.autopilotIngest("1 John 4 verse 7 to 8", now / 1000 + 1)
        await new Promise((r) => setTimeout(r, 10))
        expect(shown).toEqual(["1 John 4:7-8"])
        const done = get(ap.autopilotLog).find((e) => e.status === "done")!
        ap.undoLogEntry(done.id)
        expect(shown).toEqual(["1 John 4:7-8", "CLEAR"])
        expect(get(ap.autopilotLog).find((e) => e.id === done.id)?.status).toBe("undone")
    })
    it("kill turns it off and drops the suggestion", async () => {
        ap.setAutopilotMode("suggest")
        ap.autopilotIngest("Colossians chapter 2 verses 6 to 7", Date.now() / 1000)
        await new Promise((r) => setTimeout(r, 10))
        expect(get(ap.autopilotSuggestion)).not.toBeNull()
        ap.killAutopilot()
        expect(get(ap.autopilotMode)).toBe("off")
        expect(get(ap.autopilotSuggestion)).toBeNull()
    })
})
