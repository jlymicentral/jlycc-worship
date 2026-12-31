// State of the Songs tab. It lives here, not in the components, so switching tabs loses nothing.
import { get, writable } from "svelte/store"
import type { SongFont, SongLook } from "../../show/songFont"
import type { Show } from "../../../types/Show"
import { findOnWeb, type SongDraft } from "../../utils/aiSong"

export const songSearch = writable("")
export const songCategory = writable("all")
export const makingSong = writable(false)

export const emptySong = () => ({
    tab: "create" as "create" | "ai",
    title: "",
    artist: "",
    autoTitle: "", // last title auto-filled by quick paste, so reopening and pasting a new song retitles cleanly
    autoArtist: "",
    lyrics: "",
    font: undefined as SongFont | null | undefined, // undefined: not touched, null: screen look
    snapshot: "", // an edited song as loaded, to ask before discarding changes
    panel: "lyrics" as "lyrics" | "style" | "transition",
    editId: "", // set while an existing song is edited
    original: "", // its lyrics as loaded, to know whether they changed
    ccli: "",
    key: "",
    linesPerSlide: 2,
    linesChanged: false, // only then are the slides split again
    fontLoaded: "", // the edited song's look as loaded
    look: {} as SongLook,
    audio: null as { path: string; name: string } | null, // reference audio file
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

export function newSongNamed(title: string) {
    makeSong.update((a) => ({ ...a, tab: "create", title: title.trim() }))
    makingSong.set(true)
}

// lyrics picked in the search window: added under what is typed, title and artist only where empty
export function useSelection({ text, title, artist }: { text: string; title: string; artist: string }) {
    makeSong.update((a) => ({ ...a, tab: "create", panel: "lyrics", lyrics: a.lyrics.trim() ? `${a.lyrics.trimEnd()}\n\n${text}` : text, title: a.title.trim() || title, artist: a.artist.trim() || artist }))
    makingSong.set(true)
}

// what the dropdown shows for a song that never chose a number
const longestSlide = (show: Show) => Math.min(6, Math.max(0, ...Object.values(show.slides || {}).flatMap((slide) => (slide.items || []).map((item) => item.lines?.length || 0)))) || 2

/** What the operator can change in the dialog. */
export const songSnapshot = (a: ReturnType<typeof emptySong>) => JSON.stringify([a.title, a.artist, a.lyrics, a.ccli, a.key, a.linesPerSlide, a.font, a.look, a.audio])

/** A saved song as the edit form holds it. */
export function songEditData(id: string, show: Show, lyrics: string) {
    const data = { ...emptySong(), audio: show.referenceAudio || null, editId: id, original: lyrics, lyrics, title: show.name || "", artist: show.meta?.author || show.meta?.artist || "", ccli: show.meta?.CCLI || "", key: show.meta?.key || "", linesPerSlide: show.settings?.linesPerSlide || longestSlide(show), fontLoaded: JSON.stringify(show.settings?.songFont), font: show.settings?.songFont }
    return { ...data, snapshot: songSnapshot(data) }
}

export function editSongData(id: string, show: Show, lyrics: string) {
    search++
    makeSong.set(songEditData(id, show, lyrics))
    makingSong.set(true)
}

export async function searchWeb() {
    const current = ++search
    makeSong.update((a) => ({ ...a, searching: true, matches: [], error: "", draft: null }))
    const result = await findOnWeb(get(makeSong).query.trim())
    if (current !== search) return
    makeSong.update((a) => ({ ...a, searching: false, draft: result.draft || null, error: result.error || "" }))
}
