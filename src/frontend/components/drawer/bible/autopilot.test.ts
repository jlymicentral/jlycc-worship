import { get } from "svelte/store"
import { beforeEach, describe, expect, it, vi } from "vitest"

const shown: string[] = []
vi.mock("./bibleFast", () => ({ bibleFastEnter: vi.fn(async (ref: string) => void shown.push(ref)) }))
vi.mock("../../actions/apiHelper", () => ({ selectSlideByIndex: vi.fn(async (d: any) => void shown.push(`${d.showId}#${d.index}`)) }))
vi.mock("../../output/clear", () => ({ clearAll: vi.fn(() => void shown.push("CLEAR")) }))
vi.mock("../../helpers/setShow", () => ({ loadShows: vi.fn(async () => {}) }))
vi.mock("../../helpers/shows", () => ({ _show: () => ({ layouts: () => ({ ref: () => [[]] }) }) }))
vi.mock("../../../utils/common", () => ({ newToast: vi.fn() }))

import { failSafeActive } from "../../output/failSafe"
import { acceptSuggestion, autopilotIngest, autopilotLog, autopilotMode, autopilotReplay, autopilotSuggestion, isAutopilotPaused, killAutopilot, pauseForManualAction, setAutopilotMode, undoLogEntry } from "./autopilot"

const flush = () => new Promise((r) => setTimeout(r, 0))
let clock = 1000
const say = (text: string) => autopilotIngest(text, (clock += 100))

beforeEach(() => {
    shown.length = 0
    clock += 1000 // a new reference is never inside the repeat window of the last test
    failSafeActive.set(false)
    setAutopilotMode("off")
    autopilotLog.set([])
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
