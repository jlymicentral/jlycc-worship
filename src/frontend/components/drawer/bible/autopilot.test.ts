import { get } from "svelte/store"
import { beforeEach, describe, expect, it, vi } from "vitest"

const shown: string[] = []
vi.mock("./bibleFast", () => ({ bibleFastEnter: vi.fn(async (ref: string) => void shown.push(ref)), bibleFastAllVerses: vi.fn(async () => null), bibleFastSync: vi.fn(() => true), bibleFastStep: vi.fn(async () => void shown.push("STEP")) }))
vi.mock("../../actions/apiHelper", () => ({ selectSlideByIndex: vi.fn(async (d: any) => void shown.push(`${d.showId}#${d.index}`)) }))
vi.mock("../../output/clear", () => ({ clearAll: vi.fn(() => void shown.push("CLEAR")) }))
vi.mock("../../helpers/setShow", () => ({ loadShows: vi.fn(async () => {}) }))
let layoutRefs: any[] = []
vi.mock("../../helpers/shows", () => ({ _show: () => ({ layouts: () => ({ ref: () => [layoutRefs] }) }) }))
vi.mock("../../../utils/common", () => ({ newToast: vi.fn() }))

import { activeScripture, ai, outputs, shows, showsCache } from "../../../stores"
import { blackoutActive, failSafeActive } from "../../output/failSafe"
import { acceptSuggestion, autopilotIngest, autopilotLog, autopilotMode, autopilotPausedUntil, autopilotReplay, autopilotSuggestion, isAutopilotPaused, killAutopilot, pauseForManualAction, restoreAutopilotMode, setAutopilotMode, undoLogEntry } from "./autopilot"

const flush = () => new Promise((r) => setTimeout(r, 0))
let clock = 1000
const say = (text: string) => autopilotIngest(text, (clock += 100))

beforeEach(() => {
    shown.length = 0
    clock += 1000 // a new reference is never inside the repeat window of the last test
    failSafeActive.set(false)
    blackoutActive.set(false)
    setAutopilotMode("off")
    autopilotLog.set([])
    autopilotPausedUntil.set(0)
    outputs.set({})
    layoutRefs = []
})

describe("autopilot runtime", () => {
    it("does nothing when off", async () => {
        say("turn to John 3:16")
        await flush()
        expect(shown).toEqual([])
    })

    it("suggest mode shows a chip and only shows the verse after accept", async () => {
        setAutopilotMode("suggest")
        say("turn to Romans 8:28")
        await flush()
        expect(shown).toEqual([])
        expect(get(autopilotSuggestion)?.label).toBe("Romans 8:28")
        await acceptSuggestion()
        expect(shown).toEqual(["Romans 8:28"])
        expect(get(autopilotSuggestion)).toBeNull()
    })

    it("auto mode shows the verse, logs it, and Undo clears the screen once", async () => {
        setAutopilotMode("auto")
        say("turn to Psalm 23:1")
        await flush()
        expect(shown).toEqual(["Psalms 23:1"])
        const entry = get(autopilotLog)[0]
        expect(entry.status).toBe("done")
        undoLogEntry(entry.id)
        undoLogEntry(entry.id)
        expect(shown).toEqual(["Psalms 23:1", "CLEAR"])
        expect(get(autopilotLog)[0].status).toBe("undone")
    })

    it("never shows anything while fail-safe is on, and logs why", async () => {
        setAutopilotMode("auto")
        failSafeActive.set(true)
        say("turn to Acts 2:38")
        await flush()
        expect(shown).toEqual([])
        expect(get(autopilotLog)[0]).toMatchObject({ status: "skipped", reason: "fail-safe is on" })
    })

    it("never changes the screen behind a Black screen", async () => {
        setAutopilotMode("auto")
        blackoutActive.set(true)
        say("turn to Acts 2:38")
        await flush()
        expect(shown).toEqual([])
        expect(get(autopilotLog)[0]).toMatchObject({ status: "skipped", reason: "Black is on" })
    })

    it("a manual action pauses it for 30 s, then it works again", async () => {
        setAutopilotMode("auto")
        pauseForManualAction(Date.now())
        expect(isAutopilotPaused()).toBe(true)
        expect(isAutopilotPaused(Date.now() + 31_000)).toBe(false)
        say("turn to Hebrews 11:1")
        await flush()
        expect(shown).toEqual([])
        expect(get(autopilotLog)[0].reason).toBe("paused after a manual action")
    })

    it("F9 kill switch turns it off and drops a pending suggestion", async () => {
        setAutopilotMode("suggest")
        say("turn to Jude 1:3")
        await flush()
        killAutopilot()
        expect(get(autopilotMode)).toBe("off")
        expect(get(autopilotSuggestion)).toBeNull()
    })

    it("test replay only logs, never shows", async () => {
        const found = autopilotReplay([{ s: 0, t: "please turn to Mark 4:39" }], { start: true })
        await flush()
        expect(found.map((f) => f.label)).toEqual(["Mark 4:39"])
        expect(shown).toEqual([])
        expect(get(autopilotLog)[0].status).toBe("test")
    })
})

const text = (t: string) => ({ items: [{ lines: [{ text: [{ value: t }] }] }] })
const withSong = async () => {
    layoutRefs = [{ id: "a" }, { id: "b" }]
    shows.set({ song1: { name: "Test Song", category: null } } as any)
    showsCache.set({ song1: { slides: { a: text("amazing grace how sweet the sound"), b: text("that saved a wretch like me") } } } as any)
    setAutopilotMode("auto")
    await flush()
}
const sing = (t0: number) => {
    autopilotIngest("amazing grace how sweet the sound", t0)
    autopilotIngest("amazing grace how sweet the sound", t0 + 4)
}

describe("hardening (v0.6.3)", () => {
    it("L1: a verse heard while fail-safe was on fires when said again after it is off", async () => {
        setAutopilotMode("auto")
        failSafeActive.set(true)
        say("turn to 1 John 4 verse 7 to 8")
        await flush()
        expect(shown).toEqual([])
        failSafeActive.set(false)
        say("turn to 1 John 4 verse 7 to 8")
        await flush()
        expect(shown).toEqual(["1 John 4:7-8"])
        autopilotIngest("turn to 1 John 4 verse 7 to 8", clock + 10) // now it is up, a repeat 10 s later is ignored
        await flush()
        expect(shown).toEqual(["1 John 4:7-8"])
    })

    it("L1: a verse heard during the 30 s manual pause is not marked seen either", async () => {
        setAutopilotMode("auto")
        pauseForManualAction(Date.now())
        say("turn to Titus 2 verse 11")
        await flush()
        autopilotPausedUntil.set(0)
        say("turn to Titus 2 verse 11")
        await flush()
        expect(shown).toEqual(["Titus 2:11"])
    })

    it("L2: the idle clear is skipped when the operator changed the screen by hand", async () => {
        await withSong()
        sing(1000)
        await flush()
        expect(shown).toEqual(["song1#0"])
        outputs.set({ o: { enabled: true, out: { slide: { id: "manual", layout: "x", index: 0 } } } } as any)
        autopilotIngest("please be seated", 1070)
        await flush()
        expect(shown).toEqual(["song1#0"])
        expect(get(autopilotLog)[0]).toMatchObject({ status: "skipped", reason: "the screen was changed by hand" })
    })

    it("L2: the idle clear still clears when nothing was touched", async () => {
        await withSong()
        sing(2000)
        await flush()
        autopilotIngest("please be seated", 2070)
        await flush()
        expect(shown).toEqual(["song1#0", "CLEAR"])
    })

    it("M1: a verse and a clear from the same line run in order, clear first", async () => {
        await withSong()
        sing(3000)
        await flush()
        autopilotIngest("now turn to Hebrews 4 verse 12", 3070)
        await flush()
        expect(shown).toEqual(["song1#0", "CLEAR", "Hebrews 4:12"]) // the clear first, so the new verse stays up
    })

    it("L3: Undo puts the previous slide back when there was one, else clears", async () => {
        setAutopilotMode("auto")
        shows.set({ prev: { name: "Prev" } } as any)
        outputs.set({ o: { enabled: true, out: { slide: { id: "prev", layout: "l1", index: 3 } } } } as any)
        say("turn to Psalm 100 verse 4")
        await flush()
        undoLogEntry(get(autopilotLog)[0].id)
        expect(shown).toEqual(["Psalms 100:4", "prev#3"])

        shown.length = 0
        outputs.set({})
        say("turn to Psalm 101 verse 2")
        await flush()
        undoLogEntry(get(autopilotLog)[0].id)
        expect(shown).toEqual(["Psalms 101:2", "CLEAR"])
    })
})

describe("auto-show setting", () => {
    it("is ON for a fresh or upgraded profile", () => {
        ai.set({ stt: { micDeviceId: "mixer" } } as any)
        restoreAutopilotMode()
        expect(get(autopilotMode)).toBe("auto")
    })

    it("OFF (suggest) survives a restart", () => {
        ai.set({})
        setAutopilotMode("suggest")
        const saved = JSON.parse(JSON.stringify(get(ai)))
        autopilotMode.set("off") // the app closes
        ai.set(saved)
        restoreAutopilotMode()
        expect(get(autopilotMode)).toBe("suggest")
    })

    it("F9 is for this session only, the saved choice stays", () => {
        ai.set({})
        setAutopilotMode("suggest")
        killAutopilot()
        expect(get(autopilotMode)).toBe("off")
        restoreAutopilotMode()
        expect(get(autopilotMode)).toBe("suggest")
    })
})

describe("QA job 297", () => {
    const onScreen = (slide: any) => outputs.set({ main: { enabled: true, out: { slide } } } as any)
    const psalm = "bless the lord o my soul and all that is within me bless his holy name"
    const withPsalm = async () => {
        const { bibleFastAllVerses } = await import("./bibleFast")
        ;(bibleFastAllVerses as any).mockResolvedValueOnce({ ids: "psalm", list: [{ book: 19, chapter: 103, verse: 1, text: psalm }] })
        setAutopilotMode("auto")
        await flush()
    }

    it("next verse steps from the verse on the output, not from the one only browsed", async () => {
        const { bibleFastSync } = await import("./bibleFast")
        const sent = { id: "kjv", reference: { book: 43, chapters: [3], verses: [[16]] } }
        activeScripture.set({ id: "kjv", reference: { book: 45, chapters: [8], verses: [[1]] } }) // single click in the Bible tab
        onScreen({ id: "temp", scripture: sent })
        setAutopilotMode("auto")
        say("next verse")
        await flush()
        expect(bibleFastSync).toHaveBeenLastCalledWith(sent)
    })

    it("quoted words do not replace a song that is on the screen", async () => {
        await withPsalm()
        shows.set({ s1: { name: "Bless the Lord" } } as any)
        onScreen({ id: "s1", index: 0 })
        say(psalm)
        await flush()
        expect(shown).toEqual([])
        expect(get(autopilotSuggestion)?.label).toBe("Psalms 103:1")
        shows.set({})
    })

    it("quoted words still auto-show when no song is up", async () => {
        const { bibleFastAllVerses } = await import("./bibleFast")
        ;(bibleFastAllVerses as any).mockResolvedValueOnce({ ids: "isa", list: [{ book: 23, chapter: 40, verse: 8, text: "the grass withereth the flower fadeth but the word of our god shall stand for ever" }] })
        setAutopilotMode("auto")
        await flush()
        say("the grass withereth the flower fadeth but the word of our god shall stand for ever")
        await flush()
        expect(shown).toEqual(["Isaiah 40:8"])
    })

    it("Off then On does not bring back a held verse", async () => {
        setAutopilotMode("auto")
        say("Romans chapter eight verse twenty")
        killAutopilot()
        setAutopilotMode("auto")
        await new Promise((r) => setTimeout(r, 1100))
        expect(shown).toEqual([])
    })
})
