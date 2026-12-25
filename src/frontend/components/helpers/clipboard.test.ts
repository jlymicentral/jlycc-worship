import { beforeEach, describe, expect, it, vi } from "vitest"
import { get } from "svelte/store"

vi.mock("../../utils/popup", () => ({ confirmCustom: () => {} }))
vi.mock("../../utils/common", () => ({ newToast: () => {}, setStatus: () => {}, triggerFunction: () => {} }))
vi.mock("../context/menuClick", () => ({ removeSlide: () => {} }))
vi.mock("../../utils/shortcutsHelper", () => ({ copyFromTextField: () => {}, cutFromTextField: () => {}, isFormField: () => false }))
vi.mock("../../utils/language", () => ({ translateText: (a: string) => a }))
vi.mock("../../audio/routing/audioRoutingInit", () => ({ removeOutputAudioChannel: () => {} }))
vi.mock("../../converters/project", () => ({ getProjectsInFolder: () => [] }))
vi.mock("../../IPC/main", () => ({ sendMain: () => {} }))
vi.mock("../drawer/timers/timers", () => ({ deleteTimer: () => {} }))
vi.mock("../edit/scripts/itemHelpers", () => ({ updateSortedStageItems: () => {} }))
vi.mock("../edit/scripts/textStyle", () => ({ setCaret: () => {} }))
vi.mock("./caretHelper", () => ({ pasteText: () => {} }))
vi.mock("./history", () => ({ history: () => {} }))
vi.mock("./historyStores", () => ({ deleteStore: {} }))
vi.mock("./media", () => ({ getFileName: (a: string) => a, removeExtension: (a: string) => a }))
vi.mock("./output", () => ({ updateActiveSceneOutputs: () => {} }))
vi.mock("./setShow", () => ({ loadShows: () => {} }))
const view = vi.hoisted(() => ({ layout: "l1", ids: ["a", "b"] }))
vi.mock("./show", () => ({ checkName: (a: string) => a, getLayoutRef: () => view.ids.map((id) => ({ id })), removeTemplatesFromShow: () => {}, updateShowsList: () => {} }))
vi.mock("./shows", () => ({ _show: () => ({ slides: (ids: string[]) => ({ get: () => ids.map((id) => ({ id, group: "", items: [] })) }), get: (key: string) => (key === "settings.activeLayout" ? view.layout : {}) }) }))
vi.stubGlobal("window", { getSelection: () => null })
vi.stubGlobal("document", { activeElement: null, querySelector: () => null })

import { activePage, activeShow, clipboard, selected } from "../../stores"
import { copy, cut, slideKey } from "./clipboard"
import { deselect, dropAnchorOnPress, setShiftAnchor, shiftAnchor } from "./select"

// a plain click on a slide puts it live and leaves nothing selected
const click = (index: number, showId = "s") => {
    setShiftAnchor("slide", { index, showId }, slideKey(index))
    selected.set({ id: null, data: [] })
}

describe("copy after a plain click", () => {
    beforeEach(() => {
        view.layout = "l1"
        view.ids = ["a", "b"]
        deselect()
        clipboard.set({ id: null, data: [] })
        activeShow.set({ id: "s" } as any)
        activePage.set("show")
    })

    it("copies the slide that was clicked", () => {
        click(1)
        copy()
        expect(get(clipboard).id).toBe("slide")
        expect((get(clipboard).data as any).slides.length).toBe(1)
    })

    it("forgets the slide when another one moved into its place or the layout changed", () => {
        click(1)
        view.ids = ["b", "a"]
        copy()
        view.ids = ["a", "b"]
        view.layout = "l2"
        copy()
        expect(get(clipboard).id).toBe(null)
    })

    it("leaves a selected project, category or file alone, even for Cut", () => {
        click(0)
        for (const id of ["project", "category_shows", "audio", "show_drawer"]) {
            selected.set({ id: id as any, data: [{ id: "x" }] })
            copy()
            cut()
        }
        expect(get(clipboard).id).toBe(null)
    })

    it("forgets the slide after a press anywhere but a slide or a menu", () => {
        const on = (hit: string) => ({ closest: (q: string) => (q.includes(hit) ? {} : null) })
        click(0)
        dropAnchorOnPress(on("#slide"))
        dropAnchorOnPress(on(".contextMenu"))
        dropAnchorOnPress(on(".menus"))
        expect(shiftAnchor).not.toBe(null)
        dropAnchorOnPress(on("#scripture_verse"))
        expect(shiftAnchor).toBe(null)
    })

    it("does not cut a second slide on a second press", () => {
        click(0)
        cut()
        clipboard.set({ id: null, data: [] })
        cut()
        expect(get(clipboard).id).toBe(null)
    })

    it("does nothing after Escape, in another song, or past the last slide", () => {
        click(0)
        deselect()
        copy()
        click(0, "other")
        copy()
        click(5)
        copy()
        expect(get(clipboard).id).toBe(null)
    })
})
