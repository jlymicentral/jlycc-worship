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
vi.mock("./show", () => ({ checkName: (a: string) => a, getLayoutRef: () => [{ id: "a" }, { id: "b" }], removeTemplatesFromShow: () => {}, updateShowsList: () => {} }))
vi.mock("./shows", () => ({ _show: () => ({ slides: (ids: string[]) => ({ get: () => ids.map((id) => ({ id, group: "", items: [] })) }), get: () => ({}) }) }))
vi.stubGlobal("window", { getSelection: () => null })
vi.stubGlobal("document", { activeElement: null })

import { activePage, activeShow, clipboard, selected } from "../../stores"
import { copy } from "./clipboard"
import { deselect, setShiftAnchor } from "./select"

// a plain click on a slide puts it live and leaves nothing selected
const click = (index: number, showId = "s") => {
    setShiftAnchor("slide", { index, showId })
    selected.set({ id: null, data: [] })
}

describe("copy after a plain click", () => {
    beforeEach(() => {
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

    it("copies the clicked slide while the song list row is still highlighted", () => {
        click(0)
        selected.set({ id: "show_drawer", data: [{ id: "s" }] })
        copy()
        expect(get(clipboard).id).toBe("slide")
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
