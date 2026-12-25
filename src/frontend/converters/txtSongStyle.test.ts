import { describe, expect, it, vi } from "vitest"
import { SONG_STYLE } from "../show/twoLines"
import { activeShow, showsCache, templates } from "../stores"
import { convertText } from "./txt"

// the rest of the app is Svelte; textboxes come out with the same default style as formatTextEditor.ts
vi.mock("../components/show/formatTextEditor", () => ({ linesToTextboxes: (lines: string[]) => [{ style: "", lines: lines.map((value) => ({ align: "", text: [{ value, style: "font-size: 100px;" }] })) }] }))
vi.mock("../components/helpers/history", () => ({ history: () => {} }))
vi.mock("../utils/language", () => ({ translateText: (key: string) => key }))
vi.mock("../components/helpers/show", () => ({ checkName: (name: string) => name, getCustomMetadata: () => ({}), getLabelId: (a: string) => a }))
vi.mock("../components/edit/scripts/textStyle", () => ({ getItemText: (item: any) => item.lines.flatMap((l: any) => l.text.map((t: any) => t.value)).join(""), getSlideText: () => "" }))
vi.mock("./importHelpers", () => ({ setTempShows: () => {} }))
vi.mock("../components/helpers/setShow", () => ({ setQuickAccessMetadata: (show: any) => show }))

// a song made with 0.7.5 is open, as on an upgraded PC
function openSong(template: string) {
    const line = { align: "", text: [{ value: "old", style: "font-size: 100px;" }] }
    templates.set({ default: { name: "d", color: null, category: null, items: [] } } as any)
    showsCache.set({ old: { name: "Old", category: null, settings: { activeLayout: "a", template }, slides: { s: { group: "verse", color: null, settings: {}, notes: "", items: [{ style: "", lines: [line] }] } }, layouts: { a: { name: "", notes: "", slides: [{ id: "s" }] } } } } as any)
    activeShow.set({ id: "old" } as any)
}
const make = (category: string | null = null) => convertText({ name: "New", category, text: "[Verse]\none\ntwo\nthree", returnData: true, noFormatting: true }).show
const styles = (show: any) => [...new Set(Object.values<any>(show.slides).flatMap((s) => s.items.flatMap((i: any) => i.lines.flatMap((l: any) => l.text.map((t: any) => t.style)))))]

describe("new song", () => {
    it("takes the song look with no show open", () => {
        openSong("default")
        activeShow.set(null)
        expect(styles(make())).toEqual([SONG_STYLE])
    })

    it("takes the song look, not the open show's", () => {
        for (const template of ["default", "mwSong", ""]) {
            openSong(template)
            expect(make().settings.template).toBe("mwSong")
            expect(styles(make())).toEqual([SONG_STYLE])
        }
    })

    it("still copies the open show for a picked template or a show that is not a song", () => {
        openSong("mine")
        expect(styles(make())).toEqual(["font-size: 100px;"])
        openSong("default")
        expect(styles(make("presentation"))).toEqual(["font-size: 100px;"])
    })
})
