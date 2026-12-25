import { writable } from "svelte/store"
import { describe, expect, it, vi } from "vitest"

const ran = vi.hoisted(() => [] as any[])
vi.mock("../../audio/dBUtils", () => ({ gainToDb: () => 0, MIN_DB: -100 }))
vi.mock("../../stores", () => Object.fromEntries(["actionHistory", "actions", "audioPlaylists", "audioRouting", "audioStreams", "outputs", "runningActions", "scenes", "shows", "stageShows", "styles"].map((name) => [name, writable(name === "actionHistory" || name === "runningActions" ? [] : {})])))
vi.mock("../../utils/common", () => ({ newToast: () => {}, wait: async () => {} }))
vi.mock("../../utils/language", () => ({ translateText: (t: string) => t }))
vi.mock("../drawer/audio/metronome", () => ({ getShowBPM: () => 0 }))
vi.mock("../edit/scripts/itemHelpers", () => ({ getDynamicValue: (t: string) => t, isConditionMet: () => true }))
vi.mock("../helpers/array", () => ({ clone: (a: any) => JSON.parse(JSON.stringify(a)), keysToID: () => [] }))
vi.mock("../helpers/history", () => ({ history: () => {} }))
vi.mock("../helpers/output", () => ({ getFirstActiveOutput: () => null }))
vi.mock("../helpers/show", () => ({ getLayoutRef: () => [] }))
vi.mock("../helpers/shows", () => ({ _show: () => ({}) }))
vi.mock("./actionData", () => ({ actionData: {} }))
vi.mock("./apiHelper", () => ({ sortByClosestMatch: (a: any) => a }))
vi.mock("./midi", () => ({ convertOldMidiToNewAction: (a: any) => a }))
vi.mock("./api", () => ({
    API_ACTIONS: { lock_output: (d: any) => ran.push(["lock_output", d]), next_slide: () => ran.push(["next_slide"]) },
    // the real one asks aiGuard with what is on screen
    guardAI: (data: any) => (data.action === "lock_output" ? null : data)
}))

import { runAction } from "./actions"

describe("an AI running a saved action", () => {
    const saved = { id: "a", triggers: ["lock_output", "next_slide"], actionValues: { lock_output: { value: false } } }

    it("is guarded step by step, the operator is not", async () => {
        await runAction(saved, { source: "api", aiRole: "holder" })
        expect(ran).toEqual([["next_slide"]])
        ran.length = 0
        await runAction({ ...saved, id: "b" }, { source: "api" })
        expect(ran.map((a) => a[0])).toEqual(["lock_output", "next_slide"])
    })
})
