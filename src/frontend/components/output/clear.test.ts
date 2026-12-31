import { get } from "svelte/store"
import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({ out: {} as any, set: vi.fn() }))
vi.mock("../helpers/output", () => ({
    getAllActiveOutputs: () => [{ id: "main", out: state.out }],
    getAllActiveOutputIds: () => ["main"],
    isOutCleared: () => !state.out.slide,
    setOutput: (key: string, value: any, _toggle: boolean, id: string) => {
        state.out[key] = value
        state.set(key, id)
    },
    clearOverlayTimer: vi.fn()
}))
vi.mock("../../stores", async () => {
    const { writable } = await import("svelte/store")
    const names = "activeEdit activePage activePopup activeStage contextActive customMessageCredits drawSettings focusMode outLocked outputCache outputs outputSlideCache overlays overlayTimers playingAudio playingMetronome selected slideTimers topContextActive"
    const stores = Object.fromEntries(names.split(" ").map((n) => [n, writable<any>(null)]))
    stores.slideTimers.set({})
    stores.outputs = { subscribe: (run: any) => (run({ main: { out: state.out } }), () => {}) } as any
    return stores
})
vi.mock("../../audio/audioFading", () => ({ clearAudio: vi.fn() }))
vi.mock("../../audio/audioPlayer", () => ({ AudioPlayer: {} }))
vi.mock("../actions/actions", () => ({ customActionActivation: vi.fn() }))
vi.mock("../drawer/audio/metronome", () => ({ startMetronome: vi.fn() }))
vi.mock("../drawer/audio/bandEngine", () => ({ bandState: null, stopCueClick: vi.fn(), stopPad: vi.fn() }))
vi.mock("../helpers/array", () => ({ clone: (a: any) => structuredClone(a) }))
vi.mock("../helpers/shows", () => ({ _show: () => ({ layouts: () => ({ ref: () => [] }) }) }))
vi.mock("../timeline/TimelinePlayback", () => ({ getActiveTimelinePlayback: () => null }))
vi.stubGlobal("document", { activeElement: null })

import { clearedSlides, toggleClearSlide } from "./clear"

const verse = { id: "temp", index: 0 }

beforeEach(() => {
    state.out = { slide: verse, background: { path: "bg.mp4" }, overlays: ["logo"] }
    state.set.mockClear()
})

describe("clear the verse only", () => {
    it("removes the slide, keeps background and overlays, then shows it again", () => {
        toggleClearSlide()
        expect(state.out.slide).toBeNull()
        expect(state.out.background).toEqual({ path: "bg.mp4" })
        expect(state.out.overlays).toEqual(["logo"])
        expect(get(clearedSlides)).toEqual({ main: verse })

        toggleClearSlide()
        expect(state.out.slide).toEqual(verse)
        expect(state.set.mock.calls.map((c) => c[0])).not.toContain("background")
    })
})
