import { beforeEach, describe, expect, it, vi } from "vitest"

const written: string[] = []
vi.mock("../helpers/history", () => ({ history: (a: any) => written.push(a.newData.key) }))
vi.mock("../show/formatTextEditor", () => ({ formatText: () => written.push("text") }))
vi.mock("../../utils/common", () => ({ newToast: () => {} }))
vi.mock("../../utils/aiSong", () => ({ findOnWeb: () => {} }))

import { showsCache } from "../../stores"
import { saveSongEdit } from "./lineUp"
import { emptySong } from "./songsView"

const line = (value: string) => ({ align: "", text: [{ style: "", value }] })
const lyrics = "[Verse]\none\ntwo\nthree\nfour"
const edit = (change: object) => ({ ...emptySong(), editId: "a", title: "Song", lyrics, original: lyrics, linesPerSlide: 4, fontLoaded: undefined as any, font: undefined, ...change })

describe("saving an edited song", () => {
    beforeEach(() => {
        written.length = 0
        showsCache.set({ a: { name: "Song", meta: {}, settings: {}, slides: { s: { group: "Verse", items: [{ lines: ["one", "two", "three", "four"].map(line) }] } }, layouts: { l: { slides: [{ id: "s" }] } } } } as any)
    })

    it("leaves slides and layouts alone when only the details changed", () => {
        saveSongEdit(edit({ artist: "New Author", ccli: "123" }), lyrics)
        expect(written).toEqual(["meta"])
    })

    // the YouTube field is gone, links saved by 0.9.25 stay in the file
    it("never touches a saved youtubeRef", () => {
        showsCache.update((shows: any) => ({ a: { ...shows.a, youtubeRef: { url: "https://www.youtube.com/watch?v=M7lc1UVf-VE" } } }))
        saveSongEdit(edit({ title: "New", linesPerSlide: 2, linesChanged: true }), lyrics)
        expect(written).not.toContain("youtubeRef")
    })

    it("splits again only when the operator changed lines per slide", () => {
        saveSongEdit(edit({ linesPerSlide: 2, linesChanged: true }), lyrics)
        expect(written).toEqual(["meta", "settings", "slides", "layouts"])
    })
})
