import { describe, expect, it } from "vitest"
import { backupOf, isSongShow, planTwoLines, planUndo, prepareSongShow, SONG_STYLE, twoLineShow } from "./twoLines"

const line = (value: string, chords?: any[]) => ({ align: "", text: [{ value, style: "" }], ...(chords ? { chords } : {}) })
const box = (...values: string[]) => ({ type: "text", style: "top:0px;", lines: values.map((v) => line(v)) })
const slide = (group: string | null, lines: string[], extra: any = {}) => ({ group, color: null, settings: {}, notes: "", items: [box(...lines)], ...extra })
const show = (slides: any, ids: string[], layoutData: any = {}) => ({ name: "s", category: "song", slides, layouts: { a: { name: "", notes: "", slides: ids.map((id) => ({ id, ...layoutData[id] })) } } }) as any
const texts = (s: any, parent: string) => [parent, ...(s.slides[parent].children || [])].map((id) => s.slides[id].items[0].lines.map((l: any) => l.text[0].value))
let n = 0
const id = () => "new" + ++n

describe("twoLineShow", () => {
    it("splits pairs, odd count ends with one line, keeps labels and arrangement", () => {
        const input = show({ v: slide("verse", ["1", "2", "3", "4", "5"], { globalGroup: "verse" }), c: slide("chorus", ["6"]) }, ["v", "c", "v"])
        const before = JSON.stringify(input)
        const { show: out, changed } = twoLineShow(input, id)
        expect(changed).toBe(true)
        expect(texts(out, "v")).toEqual([["1", "2"], ["3", "4"], ["5"]])
        expect(texts(out, "c")).toEqual([["6"]])
        expect(out.slides.v.globalGroup).toBe("verse")
        expect(out.layouts.a.slides.map((a: any) => a.id)).toEqual(["v", "c", "v"])
        expect(JSON.stringify(input)).toBe(before)
        expect(twoLineShow(out, id).changed).toBe(false)
    })

    it("repacks a section across its child slides but never across groups", () => {
        const out = twoLineShow(show({ v: slide("verse", ["1", "2", "3"], { children: ["w"] }), w: slide(null, ["4", "5", "6"]), c: slide("chorus", ["7"]) }, ["v", "c"]), id).show
        expect(texts(out, "v")).toEqual([
            ["1", "2"],
            ["3", "4"],
            ["5", "6"]
        ])
        expect(texts(out, "c")).toEqual([["7"]])
    })

    it("drops the emptied child when two 1-line slides join", () => {
        const out = twoLineShow(show({ v: slide("verse", ["1"], { children: ["w"] }), w: slide(null, ["2"]) }, ["v"]), id).show
        expect(texts(out, "v")).toEqual([["1", "2"]])
        expect(out.slides.w).toBeUndefined()
    })

    it("keeps a slide with its own notes or layout data separate", () => {
        const slides = { v: slide("verse", ["1"], { children: ["w", "x"] }), w: slide(null, ["2"], { notes: "n" }), x: slide(null, ["3", "4", "5"]) }
        const out = twoLineShow(show(slides, ["v"], { v: { children: { x: { disabled: true } } } }), id).show
        expect(texts(out, "v")).toEqual([["1"], ["2"], ["3", "4"], ["5"]])
        const extra = out.slides.v.children![2]
        expect((out.layouts.a.slides[0] as any).children[extra]).toEqual({ disabled: true })
    })

    it("keeps chords with their line and splits translation boxes together", () => {
        const s = slide("verse", [])
        s.items = [{ type: "text", style: "", lines: [line("1"), line("2"), line("3", [{ id: "k", pos: 0, key: "G" }])] }, box("a", "b", "c")]
        const out = twoLineShow(show({ v: s }, ["v"]), id).show
        const child = out.slides[out.slides.v.children![0]]
        expect(child.items[0].lines![0].chords![0].key).toBe("G")
        expect(child.items[1].lines![0].text[0].value).toBe("c")
    })
})

describe("songs only", () => {
    it("skips scripture and other categories", () => {
        const categories = { hymns: { name: "", icon: "song" }, ppt: { name: "", icon: "presentation" } } as any
        expect(isSongShow({ category: null } as any, categories)).toBe(false)
        expect(isSongShow({ category: null } as any, categories, true)).toBe(true)
        expect(isSongShow({ category: "hymns" } as any, categories)).toBe(true)
        expect(isSongShow({ category: "ppt" } as any, categories)).toBe(false)
        expect(isSongShow({ category: "song", reference: { type: "scripture" } } as any, categories)).toBe(false)
        expect(isSongShow({ category: "scripture" } as any, categories)).toBe(false)
    })

    it("styles only new songs, never a picked template", () => {
        const s = slide("verse", ["1", "2", "3"])
        s.items[0].lines[1].text[0].style = "color: red;"
        const made = (template: string | null) => ({ ...show({ v: s }, ["v"]), settings: { template } })
        const out = prepareSongShow(made("default"), {})
        expect(out.settings.template).toBe("mwSong")
        expect(out.slides.v.items[0].lines![0].text[0].style).toBe(SONG_STYLE)
        expect(out.slides.v.items[0].lines![1].text[0].style).toBe("color: red;")
        expect(prepareSongShow(made("mine"), {}).settings.template).toBe("mine")
        expect(prepareSongShow(made(null), {}).settings.template).toBe(null)
    })
})

describe("library action", () => {
    it("plans only changed, unlocked songs and undo skips songs edited afterwards", () => {
        const long = () => show({ v: slide("verse", ["1", "2", "3"]) }, ["v"])
        const library = { a: long(), b: long(), locked: { ...long(), locked: true }, fine: show({ v: slide("verse", ["1"]) }, ["v"]) }
        const changes = planTwoLines(library, {})
        expect(changes.map((c) => c.id)).toEqual(["a", "b"])

        const backup = JSON.parse(JSON.stringify(backupOf(changes)))
        const current = { a: changes[0].after, b: { ...changes[1].after, slides: {} } }
        const undo = planUndo(current, backup)
        expect(undo.restore).toEqual([{ id: "a", show: library.a }])
        expect(undo.skipped).toBe(1)
    })
})

describe("which shows are songs", () => {
    const long = (group: string | null, extra: any = {}) => ({ ...show({ v: slide(group, ["1", "2", "3"], { globalGroup: group }) }, ["v"]), category: null, ...extra })

    it("needs a verse, chorus or bridge when unlabeled, except for quick lyrics", () => {
        expect(planTwoLines({ a: long("verse"), b: long("Chorus 2"), c: long("bridge"), sermon: long("intro"), locked: long("verse", { locked: true }) }, {}).map((a) => a.id)).toEqual(["a", "b", "c"])
        expect(prepareSongShow(long("intro"), {}).slides.v.items[0].lines).toHaveLength(3)
        expect(prepareSongShow(long("intro"), {}, true).slides.v.items[0].lines).toHaveLength(2)
    })

    it("never touches a locked show", () => {
        const locked = long("verse", { locked: true })
        expect(prepareSongShow(locked, {})).toBe(locked)
        expect(twoLineShow(locked).changed).toBe(false)
    })
})

describe("splitting edges", () => {
    it("does not repeat a short translation box on a single slide", () => {
        const s = slide("verse", [])
        s.items = [box("1", "2", "3", "4"), box("a")]
        const out = twoLineShow(show({ v: s }, ["v"]), id).show
        expect(out.slides[out.slides.v.children![0]].items[1].lines![0].text[0].value).toBe("")
    })

    it("does not join lines onto a slide with notes", () => {
        const out = twoLineShow(show({ v: slide("verse", ["1"], { notes: "n", children: ["w"] }), w: slide(null, ["2", "3"]) }, ["v"]), id).show
        expect(texts(out, "v")).toEqual([["1"], ["2", "3"]])
    })

    it("survives a slide without items", () => {
        const out = twoLineShow(show({ broken: { group: "intro" }, v: slide("verse", ["1", "2", "3"]) }, ["broken", "v"]), id).show
        expect(texts(out, "v")).toEqual([["1", "2"], ["3"]])
    })
})

describe("lines per slide", () => {
    const lines = ["one", "two", "three", "four", "five"].map((value) => ({ align: "", text: [{ style: "", value }] }))
    const song = (linesPerSlide?: number) => ({ settings: { linesPerSlide }, slides: { a: { group: "Verse", settings: {}, notes: "", items: [{ lines }] } }, layouts: { l: { slides: [{ id: "a" }] } } }) as any

    it("follows the song's own number, 2 when it has none", () => {
        const count = (linesPerSlide?: number) => Object.values(twoLineShow(song(linesPerSlide)).show.slides).map((slide: any) => slide.items[0].lines.length)
        expect(count()).toEqual([2, 2, 1])
        expect(count(4)).toEqual([4, 1])
        expect(count(6)).toEqual([5])
    })
})
