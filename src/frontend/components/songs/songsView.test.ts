import { get } from "svelte/store"
import { describe, expect, it, vi } from "vitest"

const found = vi.hoisted(() => [] as ((value: any) => void)[])
vi.mock("../../utils/aiSong", () => ({ findOnWeb: () => new Promise((resolve) => found.push(resolve)) }))

import { makeSong, resetMakeSong, searchWeb } from "./songsView"
import { localSongTitleKeys, newSongs, notInLibrary } from "../../utils/songs"

describe("Gumawa ng kanta state", () => {
    it("receives the search result even when the card is not on screen", async () => {
        makeSong.update((a) => ({ ...a, query: " harbor " }))
        const search = searchWeb()
        expect(get(makeSong).searching).toBe(true)
        found.pop()!({ draft: { name: "Harbor" } })
        await search
        expect(get(makeSong)).toMatchObject({ searching: false, query: " harbor ", draft: { name: "Harbor" } })
    })

    it("drops an answer that arrives after the form was reset", async () => {
        makeSong.update((a) => ({ ...a, query: "old" }))
        const search = searchWeb()
        resetMakeSong()
        found.pop()!({ draft: { name: "Old" } })
        await search
        expect(get(makeSong)).toMatchObject({ searching: false, draft: null, query: "" })
    })
})

describe("localSongTitleKeys", () => {
    it("includes only local songs and ignores presentations, archived, and private shows", () => {
        const categories: any = {
            song: { name: "Songs", icon: "song" },
            presentation: { name: "Presentation", icon: "presentation" },
            archived_songs: { name: "Old", icon: "song", isArchive: true }
        }
        const shows: any = {
            default: { name: "Welcome", category: "presentation", private: false },
            s1: { name: "10,000 Reasons", category: "song", private: false },
            s2: { name: "Uncategorized Hymn", category: null, private: false },
            s3: { name: "Private Song", category: "song", private: true },
            s4: { name: "Archived Song", category: "archived_songs", private: false }
        }

        const keys = localSongTitleKeys(shows, categories)
        expect(keys.has("welcome")).toBe(false)
        expect(keys.has("private song")).toBe(false)
        expect(keys.has("archived song")).toBe(false)
        expect(keys.has("10000 reasons")).toBe(true)
        expect(keys.has("uncategorized hymn")).toBe(true)
    })
})

describe("notInLibrary", () => {
    const folder = [{ name: "Harbor Light" }, { name: "Quiet Field" }, { name: "River (Live)" }]
    const local: any = { s1: { name: "harbor light!", category: "song" }, s2: { name: "River", category: null } }

    it("lists only the folder songs that are not downloaded, so none appears twice", () => {
        expect(notInLibrary(folder, localSongTitleKeys(local, {})).map((s) => s.name)).toEqual(["Quiet Field"])
    })

    it("applies the search box to the folder songs", () => {
        expect(notInLibrary(folder, new Set(), " fIeLd ").map((s) => s.name)).toEqual(["Quiet Field"])
        expect(notInLibrary(folder, new Set(), "zzz")).toEqual([])
    })
})

describe("newSongs", () => {
    it("skips songs already in the library and repeats inside the pack", () => {
        const pack = [{ name: "Mock Harbor" }, { name: "Mock Meadow" }, { name: "mock meadow!" }]
        expect(newSongs(pack, new Set(["mock harbor"])).map((s) => s.name)).toEqual(["Mock Meadow"])
    })
})
