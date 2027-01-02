// Songs of the saved public Drive folder (and of song packs, for download), shared by the "All" list and the "Online" view.
import { get, writable } from "svelte/store"
import { uid } from "uid"
import { Main } from "../../../types/IPC/Main"
import type { OnlineSongEntry, OnlineSongPreview } from "../../../types/OnlineSong"
import { fixShowIssues, importShow } from "../../converters/importHelpers"
import { requestMain } from "../../IPC/main"
import { categories, shows, special } from "../../stores"
import { newToast } from "../../utils/common"
import { checkName } from "../helpers/show"
import { localSongTitleKeys, notInLibrary } from "../../utils/songs"
import { fingerprint } from "./songDownloads"

type Preview = { id: string; show: Record<string, any>; preview: OnlineSongPreview }

const emptyFolder = () => ({ url: "", songs: [] as OnlineSongEntry[], loading: false, error: "" })
export const onlineFolder = writable(emptyFolder())
export const onlinePreviews = writable<Record<string, Preview>>({})
export const downloadingId = writable("")

// Cache parsed folder entries across tab switches until Refresh / Change link / Remove
const folderListCache = new Map<string, OnlineSongEntry[]>()

/** Loads the folder list; a link that works is saved. */
export async function loadFolder(url: string, force = false): Promise<boolean> {
    const trimmed = url.trim()
    if (!trimmed) return false
    const current = get(onlineFolder)
    if (!force && current.loading && current.url === trimmed) return false
    if (!force && folderListCache.has(trimmed)) {
        onlineFolder.set({ ...emptyFolder(), url: trimmed, songs: folderListCache.get(trimmed) || [] })
        return true
    }
    if (force) onlinePreviews.set({})

    const request = { ...emptyFolder(), url: trimmed, songs: current.url === trimmed ? current.songs : [], loading: true }
    onlineFolder.set(request)
    const res = await requestMain(Main.ONLINE_SONGS_LIST, { url: trimmed }, undefined, 30000)
    // a newer request, or Remove, replaced this one
    if (get(onlineFolder) !== request) return false

    if (!res) {
        onlineFolder.set({ ...request, loading: false, error: "Timed out while loading the Google Drive folder. Please try again." })
        return false
    }
    if (res.error && !res.songs?.length) {
        onlineFolder.set({ ...request, songs: [], loading: false, error: res.error })
        return false
    }

    const songs = res.songs || []
    folderListCache.set(trimmed, songs)
    onlineFolder.set({ ...request, songs, loading: false })
    special.update((a) => ({ ...a, onlineSongsUrl: trimmed }))
    return true
}

export function removeFolder() {
    folderListCache.delete(String(get(special)?.onlineSongsUrl || "").trim())
    special.update((a) => {
        const next = { ...a }
        delete next.onlineSongsUrl
        return next
    })
    onlineFolder.set(emptyFolder())
    onlinePreviews.set({})
}

export async function fetchEntry(entry: OnlineSongEntry) {
    const known = get(onlinePreviews)[entry.id]
    if (known) return { ok: true as const, data: known }
    const res = entry.pack ? await requestMain(Main.SONG_PACK_SONG, { pack: entry.pack, entry: entry.entry || "" }, undefined, 30000) : await requestMain(Main.ONLINE_SONG_FETCH, { fileId: entry.id, name: entry.name }, undefined, 30000)
    if (!res || res.error || !res.show || !res.preview) {
        return { ok: false as const, error: res?.error || (entry.pack ? "Could not load the song from the pack." : "Could not load song from Google Drive.") }
    }
    const data: Preview = { id: res.id || uid(), show: res.show, preview: res.preview }
    onlinePreviews.update((a) => ({ ...a, [entry.id]: data }))
    return { ok: true as const, data }
}

export async function downloadSong(entry: OnlineSongEntry, suppressToast = false): Promise<{ outcome: "imported" | "skipped" | "failed"; message: string }> {
    const inSongs = (name: string) => !notInLibrary([{ name }], localSongTitleKeys(get(shows), get(categories))).length
    const skipped = (name: string) => ({ outcome: "skipped" as const, message: `"${name}" is already in Songs.` })

    if (inSongs(entry.name)) return skipped(entry.name)
    downloadingId.set(entry.id)
    try {
        const fetched = await fetchEntry(entry)
        if (!fetched.ok) {
            // pack songs are on this computer, only Drive songs need internet
            const error = !entry.pack && !navigator.onLine ? "No internet. Connect to download this song. Downloaded songs still work." : fetched.error
            return { outcome: "failed", message: `${entry.name}: ${error}` }
        }
        // Re-check right before import to never overwrite an existing song of the same name
        const inner = String(fetched.data.show.name || "")
        if (inSongs(entry.name)) return skipped(entry.name)
        if (inSongs(inner)) return skipped(inner)
        const safeId = get(shows)[fetched.data.id] ? uid() : fetched.data.id
        // named after the file, so the song is matched to its folder entry and listed only once
        // the same clean-up as the import, so the mark matches the saved song
        const show = fixShowIssues(JSON.parse(JSON.stringify({ ...fetched.data.show, name: checkName(entry.name, safeId) })))!
        // marks a download that "Remove downloaded songs" may take away while it is unchanged
        show.quickAccess = { ...show.quickAccess, downloaded: fingerprint(show) }
        await importShow([{ content: JSON.stringify([safeId, show]), name: entry.fileName }], { suppressFinishedToast: suppressToast, keepPopup: true })
        if (!suppressToast) newToast(`Added "${entry.name}" to Songs`)
        return { outcome: "imported", message: `Added "${entry.name}" to Songs.` }
    } catch {
        return { outcome: "failed", message: `${entry.name}: Failed to import song.` }
    } finally {
        downloadingId.update((id) => (id === entry.id ? "" : id))
    }
}
