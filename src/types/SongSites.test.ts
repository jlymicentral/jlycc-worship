import { describe, expect, it } from "vitest"
import { SONG_SITES, isDuckDuckGoChallenge, siteAllows, songPageMeta } from "./SongSites"

describe("song search sites", () => {
    it("loads only https pages of the chosen site", () => {
        for (const site of SONG_SITES) expect(siteAllows(site.id, site.search + "x"), site.id).toBe(true)
        expect(siteAllows("songselect", "https://profile.ccli.com/account/signin")).toBe(true)
        for (const url of ["http://genius.com/x", "https://genius.com.evil.test/x", "https://evilgenius.com/x", "https://genius.com@evil.test/", "file:///etc/passwd", "javascript:alert(1)", ""]) expect(siteAllows("genius", url), url).toBe(false)
        expect(siteAllows("azlyrics", "https://www.azlyrics.com/lyrics/sample/song.html")).toBe(true)
        expect(siteAllows("azlyrics", "https://html.duckduckgo.com/html/?q=site%3Aazlyrics.com%20grace")).toBe(true)
        expect(siteAllows("azlyrics", "https://duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.azlyrics.com%2Flyrics%2Fa%2Fb.html")).toBe(true)
        // whole duckduckgo domain and non-azlyrics redirects/subframes must be blocked
        for (const blocked of ["https://duckduckgo.com/?q=anything", "https://duckduckgo.com/settings", "https://html.duckduckgo.com/other", "https://duckduckgo.com/l/", "https://duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2F", "https://www.youtube.com/embed/dQw4w9WgXcQ", "https://genius.com/x"]) {
            expect(siteAllows("azlyrics", blocked), blocked).toBe(false)
        }
        expect(siteAllows("worshiptogether", "https://www.worshiptogether.com/search-results/#?cludoquery=grace")).toBe(true)
        expect(siteAllows("worshiptogether", "https://duckduckgo.com/?q=x")).toBe(false)
        expect(siteAllows("worshiptogether", "https://www.youtube.com/embed/dQw4w9WgXcQ")).toBe(false)
        expect(siteAllows("nope", "https://genius.com/x")).toBe(false)
    })

    it("detects DuckDuckGo bot challenges", () => {
        expect(isDuckDuckGoChallenge("Unfortunately, bots use DuckDuckGo too.")).toBe(true)
        expect(isDuckDuckGoChallenge("AZLyrics - Search Results")).toBe(false)
    })

    it("reads title and artist from a song page, not from a search page", () => {
        expect(songPageMeta("azlyrics", "Sample Band - Morning Song Lyrics | AZLyrics.com")).toEqual({ title: "Morning Song", artist: "Sample Band" })
        expect(songPageMeta("ultimateguitar", "Morning Song CHORDS (ver 2) by Sample Band @ Ultimate-Guitar.Com")).toEqual({ title: "Morning Song", artist: "Sample Band" })
        expect(songPageMeta("hymnary", "Morning Song | Hymnary.org")).toEqual({ title: "Morning Song", artist: "" })
        expect(songPageMeta("genius", "Search | Genius")).toEqual({ title: "", artist: "" })
    })
})
