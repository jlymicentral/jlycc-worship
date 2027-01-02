import type { TrimmedShows } from "../../types/Show"
import type { Categories } from "../../types/Tabs"

/** Local offline thumbnail tile color + first letter from a song title. */
export function songThumb(title: string): { letter: string; bg: string } {
    const clean = String(title || "").trim()
    let hash = 0
    for (let i = 0; i < clean.length; i++) hash = (hash * 31 + clean.charCodeAt(i)) | 0
    const hue = Math.abs(hash) % 360
    const letter = (clean.match(/[\p{L}\p{N}]/u)?.[0] || "♪").toUpperCase()
    return { letter, bg: `hsl(${hue}, 42%, 34%)` }
}

export function normalizeTitleKey(title: string): string {
    return String(title || "")
        .toLowerCase()
        .replace(/\([^)]*\)/g, " ")
        .replace(/[^\p{L}\p{N}\s]/gu, "")
        .replace(/\s+/g, " ")
        .trim()
}

/** Folder songs that are not in the library yet, filtered by title. */
export function notInLibrary<T extends { name: string }>(entries: T[], localKeys: Set<string>, query = ""): T[] {
    const text = query.trim().toLowerCase()
    return entries.filter((e) => !localKeys.has(normalizeTitleKey(e.name)) && (!text || e.name.toLowerCase().includes(text)))
}

/** Pack songs to import: not in the library, and one per title. */
export function newSongs<T extends { name: string }>(entries: T[], localKeys: Set<string>): T[] {
    const seen = new Set(localKeys)
    return entries.filter((e) => {
        const key = normalizeTitleKey(e.name) || e.name.toLowerCase()
        if (seen.has(key)) return false
        seen.add(key)
        return true
    })
}

/** A show of a song category, or without a category. */
export function isSongEntry(show: { category: null | string }, categories: Categories) {
    const category = show.category
    return !category || category === "song" || category === "songs" || categories[category]?.icon === "song"
}

/** Normalized titles of local songs (excludes presentations and archived/private shows). */
export function localSongTitleKeys(shows: TrimmedShows, categories: Categories): Set<string> {
    return new Set(
        songList(shows || {}, categories || {})
            .map((s) => normalizeTitleKey(s.name || ""))
            .filter(Boolean)
    )
}

/** The Songs tab list: uncategorized and song categories, without archived ones. */
export function songList(shows: TrimmedShows, categories: Categories, category = "all", query = "") {
    const text = query.trim().toLowerCase()
    return Object.entries(shows)
        .map(([id, show]) => ({ ...show, id }))
        .filter((show) => {
            const tab = categories[show.category || ""]
            if (show.private || tab?.isArchive) return false
            if (!isSongEntry(show, categories)) return false
            if (category === "locked" ? !show.locked : category !== "all" && show.category !== category) return false
            return !text || show.name?.toLowerCase().includes(text)
        })
        .sort((a, b) => (a.name || "").localeCompare(b.name || ""))
}
