import type { TrimmedShows } from "../../types/Show"
import type { Categories } from "../../types/Tabs"

/** A show of a song category, or without a category. */
export function isSongEntry(show: { category: null | string }, categories: Categories) {
    const category = show.category
    return !category || category === "song" || category === "songs" || categories[category]?.icon === "song"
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
