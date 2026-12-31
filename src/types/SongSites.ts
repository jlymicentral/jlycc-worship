// The sites the in-app song search may open. Only these https hosts (and their subdomains) load in its window.
export const SONG_SITES = [
    { id: "songselect", name: "CCLI SongSelect", hosts: ["ccli.com"], search: "https://songselect.ccli.com/search/results?search=" },
    { id: "worshiptogether", name: "Worship Together", hosts: ["worshiptogether.com"], search: "https://www.worshiptogether.com/search-results/#?cludoquery=" },
    // search.azlyrics.com has no DNS and www.azlyrics.com/search/ needs a rotating JS token; DDG site: search returns direct azlyrics.com results
    { id: "azlyrics", name: "AZLyrics", hosts: ["azlyrics.com"], search: "https://html.duckduckgo.com/html/?q=site%3Aazlyrics.com%20" },
    { id: "ultimateguitar", name: "Ultimate Guitar", hosts: ["ultimate-guitar.com"], search: "https://www.ultimate-guitar.com/search.php?search_type=title&value=" },
    { id: "genius", name: "Genius", hosts: ["genius.com"], search: "https://genius.com/search?q=" },
    { id: "musixmatch", name: "Musixmatch", hosts: ["musixmatch.com"], search: "https://www.musixmatch.com/search?query=" },
    { id: "hymnary", name: "Hymnary", hosts: ["hymnary.org"], search: "https://hymnary.org/search?qu=" }
] as const

export type SongSiteId = (typeof SONG_SITES)[number]["id"]

export const songSite = (id: string) => SONG_SITES.find((a) => a.id === id)

const hostMatches = (hostname: string, hosts: readonly string[]) => hosts.some((host) => hostname === host || hostname.endsWith(`.${host}`))

function isAllowedAzLyricsSearch(parsed: URL, hosts: readonly string[]) {
    if (parsed.hostname === "html.duckduckgo.com" && parsed.pathname.startsWith("/html/")) return true
    if (parsed.hostname === "duckduckgo.com" && parsed.pathname === "/l/") {
        const target = parsed.searchParams.get("uddg")
        if (!target) return false
        try {
            const dest = new URL(target)
            return dest.protocol === "https:" && !dest.username && hostMatches(dest.hostname, hosts)
        } catch {
            return false
        }
    }
    return false
}

export function siteAllows(id: string, url: string) {
    const site = songSite(id)
    if (!site) return false
    try {
        const parsed = new URL(url)
        if (parsed.protocol !== "https:" || parsed.username) return false
        if (hostMatches(parsed.hostname, site.hosts)) return true
        return id === "azlyrics" && isAllowedAzLyricsSearch(parsed, site.hosts)
    } catch {
        return false
    }
}

export const isDuckDuckGoChallenge = (text: string) => /bots use duckduckgo|anomaly-modal|please complete the following challenge|verify you are human/i.test(String(text || ""))

// title and artist from a song page's window title, "" where they cannot be told apart
export function songPageMeta(id: string, pageTitle: string): { title: string; artist: string } {
    const patterns: Record<string, [RegExp, "artist-title" | "title-artist" | "title"]> = {
        songselect: [/^(.+?)\s*[|-]\s*(?:CCLI )?SongSelect.*$/i, "title"],
        worshiptogether: [/^(.+?)(?: Lyrics(?: and| &)? Chords)?\s*\|\s*(?!Worship Together)(.+?)(?:\s*\|.*)?$/i, "title-artist"],
        azlyrics: [/^(.+?) - (.+?) Lyrics \| AZLyrics/i, "artist-title"],
        ultimateguitar: [/^(.+?) (?:CHORDS|TAB)(?:\s*\(ver[^)]*\))? by (.+?) @/i, "title-artist"],
        genius: [/^(.+?) [–-] (.+?) Lyrics \| Genius/i, "artist-title"],
        musixmatch: [/^(.+?) - (.+?) (?:Lyrics )?\| Musixmatch/i, "artist-title"],
        hymnary: [/^(.+?)\s*\|\s*Hymnary/i, "title"]
    }
    const [pattern, order] = patterns[id] || []
    const found = pattern?.exec(String(pageTitle || "").trim())
    if (!found || /search/i.test(found[1])) return { title: "", artist: "" }
    if (order === "title") return { title: found[1].trim(), artist: "" }
    const [first, second] = [found[1].trim(), found[2].trim()]
    return order === "title-artist" ? { title: first, artist: second } : { title: second, artist: first }
}
