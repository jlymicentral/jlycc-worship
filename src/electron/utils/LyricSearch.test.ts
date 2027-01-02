import { describe, expect, it, vi } from "vitest"

const dead = vi.hoisted(() => ({ all: false, page: "" }))
vi.mock("electron", () => ({
    net: {
        fetch: vi.fn(async (url: string) => {
            if (url.endsWith("/page")) return { text: async () => `<div data-lyrics-container="true">${dead.page}</div>` }
            if (dead.all || !url.includes("genius.com")) throw new Error("dead")
            return { text: async () => JSON.stringify({ response: { sections: [{ type: "song", hits: [{ result: { id: 1, title: "Song", url: "https://genius.com/page", primary_artist: { name: "A" } } }] }] } }) }
        })
    }
}))
vi.mock("./requests", () => ({ fetchRequest: vi.fn(async () => Promise.reject(new Error("dead"))) }))

import { LyricSearch } from "./LyricSearch"

describe("lyric search", () => {
    it("keeps the answers of the sites that work", async () => {
        expect((await LyricSearch.search("", "one")).map((a) => a.source)).toEqual(["Genius"])
    })
    it("fails only when no site answers, and asks again afterwards", async () => {
        dead.all = true
        await expect(LyricSearch.search("", "two")).rejects.toThrow()
        dead.all = false
        expect(await LyricSearch.search("", "two")).toHaveLength(1)
    })
    it("strips only the Genius page header", async () => {
        const song = "[Verse]<br>Read More of Your Word<br>These lyrics I sing<br>Contributors to grace"
        const get = () => LyricSearch.get({ source: "Genius", key: "1", originalQuery: "page header" } as any)
        for (const header of ["", "12 ContributorsTranslationsSo Be It Lyrics", "1 ContributorSo Be It Lyrics“So Be It” is a song… Read More "]) {
            dead.page = header + song
            expect(await get(), header).toBe(song.replace(/<br>/g, "\n"))
        }
    })
})
