import { get, writable } from "svelte/store"
import { describe, expect, it, vi } from "vitest"
import { convertEasyWorship } from "./easyworship"

const m = vi.hoisted(() => ({ toasts: [] as string[] }))
const stores = vi.hoisted(() => ({}) as any)
vi.mock("./../stores", () => Object.assign(stores, { activePopup: writable(null), alertMessage: writable(""), dictionary: writable({ groups: {} }), groups: writable({}), shows: writable({}) }))
vi.mock("./importHelpers", () => ({ createCategory: () => "easyworship", setTempShows: (list: any[]) => stores.shows.update((s: any) => Object.assign(s, Object.fromEntries(list.map((a) => [a.id, a.show])))) }))
vi.mock("../utils/common", () => ({ newToast: (t: string) => m.toasts.push(t) }))
vi.mock("../utils/language", () => ({ translateText: (t: string) => t }))
vi.mock("../components/edit/scripts/itemHelpers", () => ({ DEFAULT_ITEM_STYLE: "" }))
vi.mock("../components/edit/scripts/textStyle", () => ({
    getSlidesText: (slides: any) =>
        Object.values(slides)
            .map(() => "text")
            .join("")
}))
vi.mock("../components/helpers/setShow", () => ({ setQuickAccessMetadata: (show: any) => show }))
vi.mock("../components/helpers/show", () => ({ checkName: (name: string) => name, formatToFileName: (name: string) => name, getGlobalGroup: () => "" }))
vi.mock("./txt", () => ({ trimNameFromString: (t: string) => t }))
vi.mock("./../classes/Show", () => ({
    ShowObj: class {
        settings = {}
        slides = {}
        layouts = {}
        meta = {}
    }
}))

const word = (song_id: number) => ({ song_id, words: "{\\rtf1 {\\pard one two three four\\par}}" })
const data = [
    { content: { word: [word(1), word(2), word(2)] } },
    {
        content: {
            song: [
                { rowid: 1, title: "A", song_uid: "u1" },
                { rowid: 2, title: "B", song_uid: "u2" }
            ]
        }
    }
]

describe("EasyWorship import run twice", () => {
    it("adds each song once and reports the second run as already there", () => {
        vi.stubGlobal("requestAnimationFrame", (run: () => void) => run())
        convertEasyWorship(data)
        convertEasyWorship(data)
        expect(Object.keys(get(stores.shows)).sort()).toEqual(["u1", "u2"])
        expect(m.toasts).toEqual(["EasyWorship: 2 imported, 0 already there, 0 could not be read", "EasyWorship: 0 imported, 2 already there, 0 could not be read"])
    })
})
