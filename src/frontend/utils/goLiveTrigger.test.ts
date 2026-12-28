import fs from "fs"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { get } from "svelte/store"

const setOutput = vi.hoisted(() => vi.fn())
const startShow = vi.hoisted(() => vi.fn())
const updateOut = vi.hoisted(() => vi.fn())
const advanceOutputs = vi.hoisted(() => vi.fn())
const getLayoutRef = vi.hoisted(() => vi.fn(() => [{ id: "s0" }, { id: "s1" }]))
const getFirstActiveOutput = vi.hoisted(() => vi.fn(() => ({ out: { slide: null } })))
const isOutCleared = vi.hoisted(() => vi.fn(() => true))

vi.mock("../components/helpers/output", () => ({ getFirstActiveOutput, isOutCleared, setOutput }))
vi.mock("../components/helpers/OutputHelper", () => ({ OutputHelper: { advanceOutputs } }))
vi.mock("../components/helpers/show", () => ({ getLayoutRef }))
vi.mock("../components/helpers/showActions", () => ({ startShow, updateOut }))

import { logoActive } from "../components/output/failSafe"
import { previewSlide } from "../components/output/slidePreview"
import { activeShow, outLocked, showsCache } from "../stores"
import { triggerGoLive } from "./goLiveTrigger"

describe("triggerGoLive (LIVE button & L shortcut)", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        outLocked.set(false)
        logoActive.set(true)
        previewSlide.set(null)
        activeShow.set({ id: "song1", type: "show" } as any)
        showsCache.set({ song1: { settings: { activeLayout: "lay1" } } } as any)
        isOutCleared.mockReturnValue(true)
        getFirstActiveOutput.mockReturnValue({ out: { slide: null } })
    })

    it("does nothing when outputs are locked", () => {
        outLocked.set(true)
        triggerGoLive()
        expect(get(logoActive)).toBe(true)
        expect(startShow).not.toHaveBeenCalled()
        expect(setOutput).not.toHaveBeenCalled()
        expect(advanceOutputs).not.toHaveBeenCalled()
    })

    it("starts the selected show and clears logoActive when cleared", () => {
        triggerGoLive()
        expect(get(logoActive)).toBe(false)
        expect(startShow).toHaveBeenCalledWith("song1")
    })

    it("sends the previewed slide directly when previewSlide is set", () => {
        previewSlide.set(1)
        triggerGoLive()
        expect(updateOut).toHaveBeenCalledWith("active", 1, [{ id: "s0" }, { id: "s1" }])
        expect(setOutput).toHaveBeenCalledWith("slide", { id: "song1", layout: "lay1", index: 1, line: 0 })
    })

    it("advances to the next slide when the selected show is already live", () => {
        isOutCleared.mockReturnValue(false)
        getFirstActiveOutput.mockReturnValue({ out: { slide: { id: "song1" } } } as any)
        triggerGoLive()
        expect(advanceOutputs).toHaveBeenCalledWith("next")
    })

    it("wires Key L to triggerGoLive and mounts MakeSong in MainLayout for + New song", () => {
        const shortcutsSrc = fs.readFileSync("src/frontend/utils/shortcuts.ts", "utf8")
        expect(shortcutsSrc).toContain('sundayAction.kind === "toggle_live") triggerGoLive()')
        const layoutSrc = fs.readFileSync("src/frontend/MainLayout.svelte", "utf8")
        expect(layoutSrc).toContain("import MakeSong from")
        expect(layoutSrc).toContain("{#if $makingSong}")
        expect(layoutSrc).toContain("<MakeSong />")
    })
})
