import { describe, expect, it } from "vitest"
import type { Show } from "../../types/Show"
import { getTransposedShowPayload, recallSingerKey, rememberSingerKey } from "./singerKey"

function makeSongWithChords(originalKey = "G"): Show {
    return {
        name: "Amazing Grace",
        id: "song-1",
        category: null,
        settings: { activeLayout: "default", template: null },
        timestamps: { created: 0, modified: null, used: null },
        meta: { title: "Amazing Grace", key: originalKey },
        slides: {
            s1: {
                group: "Verse 1",
                color: null,
                settings: {},
                notes: "",
                items: [
                    {
                        style: "",
                        chords: { enabled: true },
                        lines: [
                            {
                                align: "",
                                text: [{ style: "", value: "Amazing grace how sweet" }],
                                chords: [
                                    { id: "c1", pos: 0, key: "G" },
                                    { id: "c2", pos: 8, key: "C/G" },
                                    { id: "c3", pos: 14, key: "Em7" },
                                    { id: "c4", pos: 18, key: "D" }
                                ]
                            }
                        ]
                    }
                ]
            }
        },
        layouts: { default: { name: "Default", notes: "", slides: [{ id: "s1" }] } },
        media: {}
    }
}

function makeSongWithoutChords(originalKey = "G"): Show {
    const show = makeSongWithChords(originalKey)
    delete show.slides.s1.items[0].lines![0].chords
    return show
}

describe("singerKey", () => {
    it("transposes chords from original key to target key without mutating stored song", () => {
        const song = makeSongWithChords("G")
        const originalSnapshot = JSON.stringify(song.slides)

        const payload = getTransposedShowPayload(song, { targetKey: "A" })

        expect(payload.key).toBe("A")
        expect(payload.originalKey).toBe("G")
        expect(payload.semitones).toBe(2)
        expect(payload.hasChords).toBe(true)

        const transposed = payload.slides.s1.items[0].lines![0].chords!.map((c) => c.key)
        expect(transposed).toEqual(["A", "D/A", "F#m7", "E"])

        // Stored song chords are NEVER overwritten
        expect(JSON.stringify(song.slides)).toBe(originalSnapshot)
    })

    it("uses flat spelling for flat target keys (e.g. G -> Eb)", () => {
        const song = makeSongWithChords("G")
        const payload = getTransposedShowPayload(song, { targetKey: "Eb" })

        expect(payload.key).toBe("Eb")
        expect(payload.semitones).toBe(-4)
        const transposed = payload.slides.s1.items[0].lines![0].chords!.map((c) => c.key)
        expect(transposed).toEqual(["Eb", "Ab/Eb", "Cm7", "Bb"])
    })

    it("returns original slides unchanged when song has no chords", () => {
        const song = makeSongWithoutChords("G")
        const payload = getTransposedShowPayload(song, { targetKey: "C" })

        expect(payload.hasChords).toBe(false)
        expect(payload.semitones).toBe(0)
        expect(payload.key).toBe("C")
        expect(payload.slides).toBe(song.slides)
    })

    it("returns original slides unchanged when targetKey equals originalKey", () => {
        const song = makeSongWithChords("G")
        const payload = getTransposedShowPayload(song, { targetKey: "G" })

        expect(payload.hasChords).toBe(true)
        expect(payload.semitones).toBe(0)
        expect(payload.key).toBe("G")
        expect(payload.slides).toBe(song.slides)
    })

    it("handles unicode flat/sharp symbols in original and target keys", () => {
        const song = makeSongWithChords("B♭")
        song.slides.s1.items[0].lines![0].chords = [{ id: "c1", pos: 0, key: "B♭" }, { id: "c2", pos: 4, key: "E♭maj7" }]
        const payload = getTransposedShowPayload(song, { targetKey: "C" })

        expect(payload.semitones).toBe(2)
        expect(payload.slides.s1.items[0].lines![0].chords!.map((c) => c.key)).toEqual(["C", "Fmaj7"])
    })

    it("remembers and recalls key per singer per song (case-insensitive singer name)", () => {
        let map = {}
        map = rememberSingerKey(map, "Maria Santos", "song-1", "E")
        map = rememberSingerKey(map, "Juan", "song-1", "A")
        map = rememberSingerKey(map, "Maria Santos", "song-2", "Bb")

        expect(recallSingerKey(map, "maria santos", "song-1")).toBe("E")
        expect(recallSingerKey(map, "Juan", "song-1")).toBe("A")
        expect(recallSingerKey(map, "Maria Santos", "song-2")).toBe("Bb")
        expect(recallSingerKey(map, "Unknown", "song-1")).toBe("")

        // Using singer + singerKeyMap in getTransposedShowPayload auto-selects remembered key
        const song = makeSongWithChords("G")
        const payload = getTransposedShowPayload(song, { singer: "Maria Santos", singerKeyMap: map })
        expect(payload.key).toBe("E")
        expect(payload.slides.s1.items[0].lines![0].chords!.map((c) => c.key)).toEqual(["E", "A/E", "C#m7", "B"])
    })

    it("ignores invalid/empty keys without corrupting chords", () => {
        const song = makeSongWithChords("G")
        const payload = getTransposedShowPayload(song, { targetKey: "XYZ" })
        expect(payload.semitones).toBe(0)
        expect(payload.slides).toBe(song.slides)
    })
})
