import { get } from "svelte/store"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("../components/context/menuClick", () => ({ menuClick: vi.fn() }))
vi.mock("../components/drawer/bible/autopilot", () => ({ acceptSuggestion: vi.fn(), killAutopilot: vi.fn() }))
vi.mock("../components/drawer/bible/scripture", () => ({ createScriptureShow: vi.fn() }))
vi.mock("../components/helpers/clipboard", () => ({ copy: vi.fn(), cut: vi.fn(), deleteAction: vi.fn(), duplicate: vi.fn(), paste: vi.fn(), selectAll: vi.fn() }))
vi.mock("../components/helpers/history", () => ({ history: vi.fn(), redo: vi.fn(), undo: vi.fn() }))
vi.mock("../components/helpers/OutputHelper", () => ({ OutputHelper: { advanceOutputs: vi.fn() } }))
vi.mock("../components/media/video/videoPlayer", () => ({ VideoPlayer: { start: vi.fn() } }))
vi.mock("../audio/audioFading", () => ({ clearAudio: vi.fn() }))
vi.mock("../audio/audioPlayer", () => ({ AudioPlayer: { getAllPlaying: vi.fn(() => []), start: vi.fn() } }))
vi.mock("../audio/audioAnalyser", () => ({}))
vi.mock("../converters/importHelpers", () => ({ importFromClipboard: vi.fn() }))
vi.mock("../converters/project", () => ({ addSection: vi.fn() }))
vi.mock("../components/show/project", () => ({ getRecentlyUsedProjects: vi.fn(() => []), openProject: vi.fn() }))
vi.mock("../components/edit/scripts/itemHelpers", () => ({ addItem: vi.fn() }))
vi.mock("../utils/save", () => ({ save: vi.fn() }))
vi.mock("../utils/common", () => ({ hideDisplay: vi.fn(), isOutputWindow: vi.fn(() => false), togglePanels: vi.fn(), triggerFunction: vi.fn() }))
vi.mock("./popup", () => ({ triggerPopupSubmit: vi.fn() }))
vi.mock("./startup", () => ({}))
vi.mock("../components/helpers/output", () => ({
    clearOverlayTimer: vi.fn(),
    getAllActiveOutputIds: vi.fn(() => []),
    getAllActiveOutputs: vi.fn(() => []),
    getFirstActiveOutput: vi.fn(),
    isOutCleared: vi.fn(() => true),
    refreshOut: vi.fn(),
    setOutput: vi.fn(),
    startFolderTimer: vi.fn(),
    toggleOutputs: vi.fn()
}))
vi.mock("../components/output/failSafe", () => ({ isHeldCoverKey: vi.fn(() => false), toggleBlackout: vi.fn(), toggleFailSafe: vi.fn() }))
vi.mock("../IPC/main", () => ({ requestMain: vi.fn(), sendMain: vi.fn() }))
vi.mock("./request", () => ({ send: vi.fn() }))
vi.mock("../components/helpers/media", () => ({ getExtension: vi.fn(), getMedia: vi.fn(), getMediaLayerType: vi.fn(), getMediaStyle: vi.fn(), getMediaType: vi.fn() }))
vi.mock("../show/slides", () => ({ changeSlidesView: vi.fn() }))
vi.mock("../components/actions/actions", () => ({ customActionActivation: vi.fn() }))
vi.mock("../components/drawer/audio/metronome", () => ({ startMetronome: vi.fn() }))
vi.mock("../components/helpers/shows", () => ({ _show: vi.fn() }))
vi.mock("../components/timeline/TimelinePlayback", () => ({ getActiveTimelinePlayback: vi.fn() }))

import { chatOpen } from "../components/chat/chat"
import { activePopup, outputSlideCache } from "../stores"
import { previewShortcuts } from "./shortcuts"

const nonEmptyCache = { out1: { id: "show1" } } as any

describe("previewShortcuts '.' vs Escape with chat open or drawer search text", () => {
    beforeEach(() => {
        vi.useFakeTimers()
        chatOpen.set(false)
        activePopup.set(null)
        outputSlideCache.set(nonEmptyCache)
        vi.stubGlobal("document", { querySelector: () => null })
    })

    afterEach(() => {
        vi.useRealTimers()
        vi.unstubAllGlobals()
    })

    it("'.' still clears when chat is open, while Escape does not", () => {
        chatOpen.set(true)

        previewShortcuts["."]()
        expect(get(outputSlideCache)).toEqual({})

        outputSlideCache.set(nonEmptyCache)
        previewShortcuts.Escape()
        vi.runAllTimers()
        expect(get(outputSlideCache)).toEqual(nonEmptyCache)
    })

    it("'.' still clears when drawer search has text, while Escape does not", () => {
        vi.stubGlobal("document", { querySelector: (sel: string) => (sel === ".drawer_search" ? { value: "zz" } : null) })

        previewShortcuts["."]()
        expect(get(outputSlideCache)).toEqual({})

        outputSlideCache.set(nonEmptyCache)
        previewShortcuts.Escape()
        vi.runAllTimers()
        expect(get(outputSlideCache)).toEqual(nonEmptyCache)
    })

    it("Escape does not clear live output while media_preview popup is open", () => {
        activePopup.set("media_preview")
        previewShortcuts.Escape()
        vi.runAllTimers()
        expect(get(outputSlideCache)).toEqual(nonEmptyCache)
    })

    it("Escape does not clear live output while the Cloud Library popup is open", () => {
        activePopup.set("cloud_library")
        previewShortcuts.Escape()
        vi.runAllTimers()
        expect(get(outputSlideCache)).toEqual(nonEmptyCache)
    })

    it("Escape clears when chat is closed and drawer search is empty", () => {
        previewShortcuts.Escape()
        vi.runAllTimers()
        expect(get(outputSlideCache)).toEqual({})
    })
})
