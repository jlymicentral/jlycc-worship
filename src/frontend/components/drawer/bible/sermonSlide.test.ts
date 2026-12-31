import { beforeEach, describe, expect, it, vi } from "vitest"

const save = vi.hoisted(() => vi.fn())
vi.mock("../../../converters/importHelpers", () => ({ createCategory: () => "sermon", setTempShows: save }))
vi.mock("../../../utils/common", () => ({ newToast: vi.fn() }))
vi.mock("../../edit/scripts/itemHelpers", () => ({ DEFAULT_ITEM_STYLE: "" }))
vi.mock("../../helpers/show", () => ({ checkName: (name: string) => name }))
vi.mock("../../../classes/Show", () => ({
    ShowObj: class {
        layouts: any
        constructor(_private: boolean, _category: string, layoutId: string) {
            this.layouts = { [layoutId]: { slides: [] } }
        }
    }
}))

import { makeSermonSlide } from "./sermonSlide"

beforeEach(() => save.mockClear())

describe("make slide from a transcript line", () => {
    it("saves one slide with the line, named by its first words", () => {
        makeSermonSlide("  Grace is  enough for you today and every single day ")
        const [[[{ show }]]] = save.mock.calls
        expect(show.name).toBe("Grace is enough for you today…")
        expect(Object.values<any>(show.slides)[0].items[0].lines[0].text[0].value).toBe("Grace is enough for you today and every single day")
    })

    it("does nothing for an empty line", () => {
        makeSermonSlide("   ")
        expect(save).not.toHaveBeenCalled()
    })
})
