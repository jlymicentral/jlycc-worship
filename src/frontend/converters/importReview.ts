import { uid } from "uid"
import type { Show, TrimmedShows } from "../../types/Show"

export interface ReviewSong {
    id: string
    show: Show
    duplicate: boolean
}

const key = (name: string) =>
    name
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim()

/** What a folder import would add. Every song gets a new id, so nothing in the library can be overwritten. */
export function reviewSongs(found: { show: Show }[], library: TrimmedShows): ReviewSong[] {
    const names = new Set(Object.values(library || {}).map((show) => key(show?.name || "")))

    return found.map(({ show }) => {
        const name = key(show.name || "")
        // the importers number a taken name ("Song 2")
        const duplicate = names.has(name) || names.has(name.replace(/ \d+$/, ""))
        names.add(name)
        return { id: uid(), show, duplicate }
    })
}
