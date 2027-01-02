import fs from "node:fs"
import path from "node:path"
import { gunzipSync } from "node:zlib"
import { get } from "svelte/store"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const shown: string[] = []
vi.mock("./bibleFast", () => ({ bibleFastEnter: vi.fn(async (ref: string) => void shown.push(ref)), bibleFastAllVerses: vi.fn(async () => null), bibleFastSync: vi.fn(() => true), bibleFastStep: vi.fn(async () => void shown.push("STEP")) }))
vi.mock("../../actions/apiHelper", () => ({ selectSlideByIndex: vi.fn(async (d: any) => void shown.push(`${d.showId}#${d.index}`)) }))
vi.mock("../../output/clear", () => ({ clearAll: vi.fn(() => void shown.push("CLEAR")) }))
vi.mock("../../helpers/setShow", () => ({ loadShows: vi.fn(async () => {}) }))
let layoutRefs: any[] = []
vi.mock("../../helpers/shows", () => ({ _show: () => ({ layouts: () => ({ ref: () => [layoutRefs] }) }) }))
vi.mock("../../../utils/common", () => ({ newToast: vi.fn() }))

import { activeProject, activeScripture, ai, categories, outLocked, outputs, projects, shows, showsCache } from "../../../stores"
import { blackoutActive, failSafeActive } from "../../output/failSafe"
import { selectSlideByIndex } from "../../actions/apiHelper"
import { bibleFastAllVerses, bibleFastEnter } from "./bibleFast"
import { acceptSuggestion, autopilotIngest, autopilotLog, autopilotMode, autopilotPausedUntil, autopilotReplay, autopilotSuggestion, heldVerseReturn, isAutopilotPaused, killAutopilot, pauseForManualAction, restoreAutopilotMode, returnToPreacherSlide, setAutopilotMode, undoLogEntry } from "./autopilot"

const flush = () => new Promise((r) => setTimeout(r, 0))
let clock = 1000
const say = (text: string) => autopilotIngest(text, (clock += 100))

beforeEach(() => {
    shown.length = 0
    clock += 1000 // a new reference is never inside the repeat window of the last test
    failSafeActive.set(false)
    blackoutActive.set(false)
    outLocked.set(false)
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
    shows.set({ song1: { name: "Test Song", category: "song" } } as any)
    showsCache.set({ song1: { category: "song", slides: { a: text("amazing grace how sweet the sound"), b: text("that saved a wretch like me") } } } as any)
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
        shows.set({ prev: { name: "Prev", category: "presentation" } } as any) // not a song, so the verse shows by itself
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
        shows.set({ s1: { name: "Bless the Lord", category: "song" } } as any)
        showsCache.set({ s1: { category: "song", slides: {} } } as any)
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

describe("lyrics lock (praise and worship)", () => {
    const onScreen = (id: string) => outputs.set({ o: { enabled: true, out: { slide: { id, layout: "l", index: 0 } } } } as any)
    const show = (category: string | null, group = "") => {
        shows.set({ x: { name: "X", category } } as any)
        showsCache.set({ x: { category, slides: { a: { group, items: [] } } } } as any)
    }
    beforeEach(() => {
        activeProject.set(null)
        projects.set({})
        categories.set({ hymns: { name: "Hymns", icon: "song" }, presentation: { name: "Presentation", icon: "presentation" } } as any)
    })

    it.each(["song", "hymns", null])("a spoken reference over a song (category %s) is only suggested", async (category) => {
        setAutopilotMode("auto")
        show(category, category ? "" : "Verse")
        onScreen("x")
        say("John 3:16")
        await flush()
        expect(shown).toEqual([])
        expect(get(autopilotSuggestion)?.label).toBe("John 3:16")
        await acceptSuggestion() // the operator can still put it up
        expect(shown).toEqual(["John 3:16"])
    })

    it("a verse is only suggested while lyrics were heard lately, even on a blank screen", async () => {
        await withSong()
        sing(10_000)
        await flush()
        autopilotIngest("turn to Romans 8:28", 10_010)
        await flush()
        expect(shown).toEqual(["song1#0"])
        expect(get(autopilotSuggestion)?.label).toBe("Romans 8:28")
    })

    it.each([
        ["a sermon slide show", "x"],
        ["a blank screen", ""]
    ])("over %s the verse still shows by itself", async (_name, id) => {
        setAutopilotMode("auto")
        show("presentation")
        if (id) onScreen(id)
        say("turn to John 3:16")
        await flush()
        expect(shown).toEqual(["John 3:16"])
    })

    it("the idle clear never blanks a song on output", async () => {
        await withSong()
        sing(20_000)
        await flush()
        onScreen("song1")
        autopilotIngest("let us lift our hands and praise him", 20_070)
        await flush()
        expect(shown).toEqual(["song1#0"])
        expect(get(autopilotLog)[0]).toMatchObject({ status: "skipped", reason: "a song is on screen" })
    })

    const library = async (lineup: string[]) => {
        layoutRefs = [{ id: "a" }]
        shows.set({ set: { name: "Set", category: "song" }, other: { name: "Other", category: "song" }, points: { name: "Points", category: "presentation" } } as any)
        showsCache.set({ set: { category: "song", slides: { a: text("amazing grace how sweet the sound") } }, other: { category: "song", slides: { a: text("blessed assurance jesus is mine") } }, points: { category: "presentation", slides: { a: text("three keys to stronger faith today") } } } as any)
        projects.set({ p: { name: "Sunday", shows: lineup.map((id) => ({ id })) } } as any)
        activeProject.set("p")
        setAutopilotMode("auto")
        await flush()
    }
    const twice = async (line: string, t: number) => {
        autopilotIngest(line, t)
        autopilotIngest(line, t + 4)
        await flush()
    }

    it("follows only the songs in the project lineup, and picks up a lineup change", async () => {
        await library(["set", "points"])
        await twice("blessed assurance jesus is mine", 30_000)
        await twice("three keys to stronger faith today", 30_100)
        expect(shown).toEqual([])
        projects.set({ p: { name: "Sunday", shows: [{ id: "other" }] } } as any)
        await flush()
        await twice("blessed assurance jesus is mine", 30_200)
        expect(shown).toEqual(["other#0"])
    })

    it("follows the whole library when the project has no songs", async () => {
        await library(["points"])
        await twice("blessed assurance jesus is mine", 40_000)
        expect(shown).toEqual(["other#0"])
    })
})

describe("confirmed follow only", () => {
    it("one matching lyric line does not turn a spoken reference into a suggestion", async () => {
        await withSong()
        autopilotIngest("amazing grace how sweet the sound", 50_000)
        autopilotIngest("turn to Romans 8:28", 50_010)
        await flush()
        expect(shown).toEqual(["Romans 8:28"])
    })
})

describe("uncategorized shows", () => {
    const uncategorized = async (group: string) => {
        layoutRefs = [{ id: "a" }]
        const slide = (t: string, g = "") => ({ ...text(t), group: g })
        shows.set({ u: { name: "U", category: null }, set: { name: "Set", category: "song" } } as any)
        showsCache.set({ u: { category: null, slides: { a: slide("three keys to stronger faith today", group) } }, set: { category: "song", slides: { a: slide("amazing grace how sweet the sound") } } } as any)
        projects.set({ p: { name: "Sunday", shows: [{ id: "u" }, { id: "set" }] } } as any)
        activeProject.set("p")
        setAutopilotMode("auto")
        await flush()
        outputs.set({ o: { enabled: true, out: { slide: { id: "u", layout: "l", index: 0 } } } } as any)
    }
    const followed = async (t0: number) => {
        autopilotIngest("three keys to stronger faith today", t0)
        autopilotIngest("three keys to stronger faith today", t0 + 4)
        await flush()
        return shown.includes("u#0")
    }

    it("without Verse or Chorus groups it is not a song: the verse shows and it is not followed", async () => {
        await uncategorized("")
        say("turn to John 3:16") // first: lyric words just before it would make the reference part of a sentence
        await flush()
        expect(shown).toEqual(["John 3:16"])
        outputs.set({ o: { enabled: true, out: { slide: { id: "u", layout: "l", index: 0 } } } } as any)
        expect(await followed(60_000)).toBe(false)
    })

    it.each(["Verse 1", "Chorus"])("with a %s group it is protected and followed", async (group) => {
        await uncategorized(group)
        say("turn to John 3:16")
        await flush()
        expect(shown).toEqual([])
        expect(await followed(70_000 + group.length * 100)).toBe(true)
    })
})

describe("return to the sermon slide after the verse", () => {
    const sermon = { id: "points", layout: "l1", index: 2 }
    const slide = () => get(outputs).o?.out?.slide as any
    const put = (s: any) => outputs.set({ o: { enabled: true, out: { slide: s } } } as any)
    const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
    const speak = async (line: string) => {
        autopilotIngest(line, (clock += 1))
        await wait(0)
    }
    // puts the reference on the mocked output the way playScripture does
    const enter = async (ref: string) => {
        shown.push(ref)
        const verse = Number(/:(\d+)/.exec(ref)![1])
        put({ id: "temp", scripture: { id: "kjv", reference: { book: 43, chapters: [3], verses: [ref.includes("-") ? [verse, verse + 1] : [verse]] } } })
        return true
    }
    const verses = [
        [16, "For God so loved the world, that he gave his only begotten Son"],
        [17, "For God sent not his Son into the world to condemn the world"],
        [18, "He that believeth on him is not condemned"]
    ].map(([verse, t]) => ({ book: 43, chapter: 3, verse: verse as number, text: t as string }))

    beforeEach(async () => {
        vi.useFakeTimers()
        vi.mocked(bibleFastEnter).mockImplementation(enter)
        vi.mocked(bibleFastAllVerses).mockResolvedValue({ ids: "kjv", list: verses })
        activeProject.set(null)
        projects.set({})
        shows.set({ points: { name: "Points", category: "presentation" } } as any)
        showsCache.set({ points: { category: "presentation", slides: {} } } as any)
        setAutopilotMode("auto")
        await wait(0)
        put(sermon)
    })
    afterEach(() => {
        setAutopilotMode("off")
        vi.useRealTimers()
        vi.mocked(bibleFastEnter).mockImplementation(async (ref: string) => (shown.push(ref), true))
        vi.mocked(bibleFastAllVerses).mockResolvedValue(null)
    })

    it("heard verse goes live and HOLDS: no auto-return on timer, operator click/Space returns", async () => {
        await speak("turn to John 3:16")
        await speak("for God so loved the world")
        await wait(60_000)
        expect(slide().id).toBe("temp")
        expect(shown).toEqual(["John 3:16"])
        expect(get(heldVerseReturn)).toEqual({ label: "Points" })
        expect(returnToPreacherSlide()).toBe(true)
        await wait(0)
        expect(shown).toEqual(["John 3:16", "points#2"])
        expect(get(heldVerseReturn)).toBeNull()
    })

    it("a second heard verse replaces the first and still returns to the first slide on operator return", async () => {
        await speak("turn to John 3:16")
        await wait(20_000)
        await speak("turn to John 3:18")
        await wait(60_000)
        expect(shown).toEqual(["John 3:16", "John 3:18"])
        expect(returnToPreacherSlide()).toBe(true)
        await wait(0)
        expect(shown).toEqual(["John 3:16", "John 3:18", "points#2"])
    })

    it("output lock blocks returning to the preacher slide without destroying the hold", async () => {
        await speak("turn to John 3:16")
        outLocked.set(true)
        expect(returnToPreacherSlide()).toBe(false)
        await wait(0)
        expect(shown).toEqual(["John 3:16"])
        outLocked.set(false)
        expect(returnToPreacherSlide()).toBe(true)
        await wait(0)
        expect(shown).toEqual(["John 3:16", "points#2"])
    })

    it.each([
        ["a click or key", () => pauseForManualAction()],
        ["fail-safe toggled on and off", () => (failSafeActive.set(true), failSafeActive.set(false))],
        ["Black toggled on and off", () => (blackoutActive.set(true), blackoutActive.set(false))]
    ])("M3: %s keeps the held verse return slide intact", async (_name, act) => {
        await speak("turn to John 3:16")
        act()
        expect(get(heldVerseReturn)).toEqual({ label: "Points" })
        expect(returnToPreacherSlide()).toBe(true)
        await wait(0)
        expect(shown).toEqual(["John 3:16", "points#2"])
    })

    it.each([
        ["a slide changed from a phone or the API", () => put({ id: "points", layout: "l1", index: 3 })],
        ["another verse picked by hand", () => put({ id: "temp", scripture: { id: "kjv", reference: { book: 1, chapters: [1], verses: [[1]] } } })],
        ["autopilot off", () => killAutopilot()]
    ])("%s cancels the return", async (_name, act) => {
        await speak("turn to John 3:16")
        act()
        expect(returnToPreacherSlide()).toBe(false)
        await wait(0)
        expect(shown).toEqual(["John 3:16"])
    })

    describe("the idle clear never touches the restored slide", () => {
        const hear = async (line: string, t: number) => {
            await wait(5000) // a new sentence for the voice module
            autopilotIngest(line, t)
            await wait(0)
        }
        const worshipThenSermon = async (t0: number) => {
            layoutRefs = [{ id: "a" }, { id: "b" }]
            shows.set({ song1: { name: "Test Song", category: "song" }, points: { name: "Points", category: "presentation" } } as any)
            showsCache.set({ song1: { category: "song", slides: { a: text("amazing grace how sweet the sound"), b: text("saved wretch like me today friend") } }, points: { category: "presentation", slides: {} } } as any)
            setAutopilotMode("auto")
            await wait(0)
            await hear("amazing grace how sweet the sound", t0)
            await hear("amazing grace how sweet the sound", t0 + 4)
            expect(shown).toEqual(["song1#0"])
            put(sermon)
            shown.length = 0
        }
        const staysUp = async (t: number) => {
            expect(returnToPreacherSlide()).toBe(true)
            await wait(0)
            expect(shown).toEqual(["John 3:16", "points#2"])
            await hear("please be seated", t)
            await hear("turn to your neighbor", t + 100)
            expect(get(autopilotLog).filter((e) => e.kind === "clear")).toMatchObject([{ status: "skipped", reason: "the slide was put back" }])
            expect(shown).toEqual(["John 3:16", "points#2"])
            expect(slide().id).toBe("points")
        }
        beforeEach(() => {
            vi.mocked(selectSlideByIndex).mockImplementation(async (d: any) => {
                shown.push(`${d.showId}#${d.index}`)
                put({ id: d.showId, layout: d.layoutId, index: d.index })
            })
        })
        afterEach(() => {
            vi.mocked(selectSlideByIndex).mockImplementation(async (d: any) => void shown.push(`${d.showId}#${d.index}`))
        })

        it("after a weak lyric-like line", async () => {
            await worshipThenSermon(80_000)
            await hear("saved wretch like me", 80_054) // 4 of 6 words: matches, too weak to move the screen
            expect(shown).toEqual([])
            await hear("turn to John 3:16", 80_074)
            await staysUp(80_120)
        })

        it("after a suggestion accepted right after worship", async () => {
            await worshipThenSermon(90_000)
            await hear("turn to John 3:16", 90_020)
            expect(shown).toEqual([])
            await acceptSuggestion()
            await staysUp(90_070)
        })
    })

    it("nothing was up before: the verse stays", async () => {
        outputs.set({})
        await speak("turn to John 3:16")
        await wait(60_000)
        expect(shown).toEqual(["John 3:16"])
    })
})

// the whole Auto path: speech fragments -> autopilotIngest -> voice -> screen, with an indexed verse to check against
describe("bare references through Auto mode (0.9.36)", () => {
    const speak = async (text: string) => {
        const words = text.split(" ")
        words.forEach((w, i) => autopilotIngest(w, (clock += 1), { settled: i === words.length - 1 }))
        await flush()
    }
    // the real KJV and Ang Dating Biblia text of every reference used below
    const verses = () => {
        const used = ["42.1.1", "42.1.20", "42.2.10", "42.11.30", "43.1.1", "43.1.10", "43.1.20", "43.1.30", "43.2.20", "43.3.16", "43.3.17", "43.5.30", "43.9.11"]
        return ["kjv.json.gz", "adb1905.json.gz"].flatMap((name) => {
            const books = JSON.parse(gunzipSync(fs.readFileSync(path.resolve("public/bibles", name))).toString("utf8")).books
            return used.map((ref) => {
                const [book, chapter, verse] = ref.split(".").map(Number)
                const found = books
                    .find((b: any) => b.number === book)
                    .chapters.find((c: any) => c.number === chapter)
                    .verses.find((v: any) => v.number === verse)
                return { book, chapter, verse, text: found.text || found.value }
            })
        })
    }
    const auto = async () => {
        vi.mocked(bibleFastAllVerses).mockResolvedValue({ ids: "t", list: verses() } as any)
        setAutopilotMode("auto")
        await new Promise((r) => setTimeout(r, 100))
    }

    it.each(["john 3 16", "juan tres disiseis", "john 316", "john 3 16 for god so loved"])("shows: %s", async (line) => {
        await auto()
        await speak(line)
        expect(shown).toEqual(["John 3:16"])
    })

    it.each(["call john 9 11", "kita tayo ni john 1 30", "i will see john 1 20", "text mo si john 5 30", "room john 2 20", "ang sabi ko kay john 2 20", "pumunta si lucas dos dies", "luke 120", "luke 1130", "john 1 10 in the world there are many", "john 3 17 into the world we go", "john 3 16 that he gave us a lot"])("never puts ordinary talk on screen: %s", async (line) => {
        await auto()
        // verse 20 and 30 are held 900 ms before they go out
        const held = () => new Promise((r) => setTimeout(r, 1000))
        await speak(line)
        await held()
        setAutopilotMode("off")
        await auto()
        autopilotIngest(line, (clock += 100), { settled: true }) // and as one fragment
        await held()
        expect(shown).toEqual([])
    })

    it("only suggests when ordinary speech follows", async () => {
        await auto()
        await speak("john 3 16 people came to church")
        expect(shown).toEqual([])
        expect(get(autopilotSuggestion)?.label).toBe("John 3:16")
    })
})
