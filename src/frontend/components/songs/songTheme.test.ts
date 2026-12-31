import { describe, expect, it, vi } from "vitest"

const history = vi.hoisted(() => vi.fn())
vi.mock("../helpers/history", () => ({ history }))
vi.mock("../../stores", async () => ({ categories: (await import("svelte/store")).writable({}) }))
vi.mock("../../show/twoLines", () => ({ prepareSongShow: (show: any) => show }))

import { applySongTheme, previewSlides } from "./songTheme"

describe("new song", () => {
    it("lists slides in play order, with child slides and repeats", () => {
        const show = { layouts: { l: { slides: [{ id: "v" }, { id: "c" }, { id: "v" }] } }, slides: { v: { group: "Verse", children: ["v2"] }, v2: { group: null }, c: { group: "Chorus" } } } as any
        expect(previewSlides(show).map((s) => s.group)).toEqual(["Verse", null, "Chorus", "Verse", null])
    })

    it("applies the chosen theme only", () => {
        applySongTheme("song1", "")
        expect(history).not.toHaveBeenCalled()
        applySongTheme("song1", "mine")
        expect(history).toHaveBeenCalledWith(expect.objectContaining({ id: "TEMPLATE", newData: { id: "mine", data: { createItems: true } }, location: { page: "none", override: "show#song1" } }))
    })
})
