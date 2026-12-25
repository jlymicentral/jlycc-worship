// State of the Songs tab. It lives here, not in the components, so switching tabs loses nothing.
import { get, writable } from "svelte/store"
import { findOnWeb, type SongDraft } from "../../utils/aiSong"

export const songSearch = writable("")
export const songCategory = writable("all")
export const makingSong = writable(false)

const emptySong = () => ({
    tab: "create" as "create" | "ai",
    title: "",
    lyrics: "",
    query: "",
    matches: [] as { id: string; name: string }[],
    searching: false,
    error: "",
    draft: null as SongDraft | null
})
export const makeSong = writable(emptySong())

let search = 0 // an answer for an older or reset form is dropped

export function resetMakeSong() {
    search++
    makeSong.set(emptySong())
}

export async function searchWeb() {
    const current = ++search
    makeSong.update((a) => ({ ...a, searching: true, matches: [], error: "", draft: null }))
    const result = await findOnWeb(get(makeSong).query.trim())
    if (current !== search) return
    makeSong.update((a) => ({ ...a, searching: false, draft: result.draft || null, error: result.error || "" }))
}
