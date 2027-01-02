import { describe, expect, it } from "vitest"
import { chordsLabel, filterCloudSongs } from "./cloudSongs"

const songs = [
    { id: "a", name: "Amazing Grace", fileName: "Amazing Grace.show", author: "John Newton", chords: true },
    { id: "b", name: "Bless the Lord", fileName: "Bless the Lord.show", chords: false },
    { id: "c", name: "Cornerstone", fileName: "Cornerstone.show" }
]

describe("cloud songs", () => {
    it("filters by title or author, chords and not downloaded", () => {
        const missing = new Set(["b", "c"])
        expect(filterCloudSongs(songs, "", "all", missing).map((s) => s.id)).toEqual(["a", "b", "c"])
        expect(filterCloudSongs(songs, "newton", "all", missing).map((s) => s.id)).toEqual(["a"])
        expect(filterCloudSongs(songs, "LORD", "all", missing).map((s) => s.id)).toEqual(["b"])
        expect(filterCloudSongs(songs, "", "chords", missing).map((s) => s.id)).toEqual(["a"])
        expect(filterCloudSongs(songs, "", "missing", missing).map((s) => s.id)).toEqual(["b", "c"])
        expect(filterCloudSongs(songs, "grace", "missing", missing)).toEqual([])
    })

    it("never guesses chords", () => {
        expect(chordsLabel(true)).toMatchObject({ kind: "yes", label: "Has chords" })
        expect(chordsLabel(false)).toMatchObject({ kind: "no", label: "No chords" })
        expect(chordsLabel(undefined)).toMatchObject({ kind: "unknown", glyph: "–" })
    })

    it("stays fast with 2000+ rows", () => {
        const many = Array.from({ length: 5000 }, (_, i) => ({ id: `id${i}`, name: `Song ${i}`, fileName: `Song ${i}.show`, author: `Writer ${i % 50}`, chords: i % 2 === 0 }))
        const t = performance.now()
        const out = filterCloudSongs(many, "writer 8", "chords", new Set(many.map((s) => s.id)))
        expect(out.length).toBeGreaterThan(0)
        expect(performance.now() - t).toBeLessThan(100)
    })
})
