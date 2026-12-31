// Song packs: the "Add song pack" button, and .mwpack files opened from the file manager.
// A pack only lists its titles. A song is added to Songs when the user downloads it.
import { get, writable } from "svelte/store"
import { Main } from "../../../types/IPC/Main"
import type { OnlineSongEntry } from "../../../types/OnlineSong"
import { fixShowIssues } from "../../converters/importHelpers"
import { requestMain } from "../../IPC/main"
import { categories, projects, shows, showsCache } from "../../stores"
import { newToast } from "../../utils/common"
import { confirmCustom } from "../../utils/popup"
import { songList } from "../../utils/songs"
import { normalizeTitleKey } from "../../utils/ytSongLyrics"
import { history } from "../helpers/history"
import { readShow } from "../helpers/setShow"
import { checkName } from "../helpers/show"
import { onlineFolder, onlinePreviews } from "./onlineFolder"
import { isUntouched } from "./songDownloads"
import { songCategory } from "./songsView"
import { inBatches } from "../../utils/inBatches"

export const packSongs = writable<OnlineSongEntry[]>([])

let ready = false
let queue: Promise<unknown> = Promise.resolve()

/** Called once the library has loaded: packs that started the app are waiting. */
export function startSongPacks() {
    ready = true
    return openPendingPacks()
}

export function openPendingPacks() {
    if (!ready) return
    return run(false)
}

export const addSongPack = () => run(true)

// one at a time, so an older list never replaces a newer one
function run(choose: boolean) {
    queue = queue
        .then(() => loadPacks(choose))
        .catch((err) => {
            console.error(err)
            newToast("Could not add the song pack.")
        })
    return queue
}

async function loadPacks(choose: boolean) {
    // the file dialog can stay open for a long time
    const res = await requestMain(Main.SONG_PACK, { choose }, undefined, choose ? 3600000 : 60000)
    if (res?.error) newToast(res.error)
    if (!res?.songs) return

    packSongs.set(res.songs)
    if (!res.opened) return
    onlinePreviews.set({})
    songCategory.set("all")
    newToast("Song pack opened. Search for a song, then click download to add it.")
}

let removing = false

/** Removes unchanged downloads that can be downloaded again. Only runs from its button, and asks first. */
export async function removeDownloadedSongs() {
    if (removing) return
    removing = true
    try {
        await removeUnchanged()
    } catch (err) {
        console.error(err)
        newToast("Could not remove the songs.")
    } finally {
        removing = false
    }
}

async function removeUnchanged() {
    const sources = [...get(onlineFolder).songs, ...get(packSongs)]
    const titles = new Set(sources.map((a) => normalizeTitleKey(a.name)).filter(Boolean))
    const found = songList(get(shows), get(categories)).filter((a) => !a.locked && titles.has(normalizeTitleKey(a.name)))
    newToast("Checking downloaded songs...")
    // read without loading them into the app: a library can hold thousands of songs
    const cache: Record<string, any> = {}
    await inBatches(found, async (a) => {
        const show = get(showsCache)[a.id] || (await readShow(a.id).catch(() => null))
        if (show) cache[a.id] = { ...show, name: a.name }
    })

    // songs without a mark are compared with the song in the pack
    const unmarked = new Set(found.filter((a) => !a.quickAccess?.downloaded).map((a) => normalizeTitleKey(a.name)))
    const originals = new Map<string, any[]>()
    for (const pack of new Set(get(packSongs).map((a) => a.pack!))) {
        const wanted = get(packSongs).filter((a) => a.pack === pack && unmarked.has(normalizeTitleKey(a.name)))
        if (!wanted.length) continue
        const read = await requestMain(Main.SONG_PACK_SHOWS, { pack, entries: wanted.map((a) => a.entry!) }, undefined, 120000)
        for (const { name, entry } of wanted) {
            const show = read?.[entry!]?.show
            const key = normalizeTitleKey(name)
            if (show) originals.set(key, [...(originals.get(key) || []), show])
        }
    }

    const ids = found
        .filter((a) => {
            if (!cache[a.id]) return false
            const copies = (originals.get(normalizeTitleKey(a.name)) || []).map((show) => fixShowIssues({ ...show, name: checkName(show.name, a.id) } as any))
            return isUntouched(cache[a.id], copies)
        })
        .map((a) => a.id)
    if (!ids.length) return newToast("No unchanged downloaded songs to remove.")

    const inServices = new Set(Object.values(get(projects)).flatMap((a) => (a.shows || []).map((b) => b.id)))
    const used = ids.filter((id) => inServices.has(id)).length
    const note = used ? ` ${used} of them are in a service.` : ""
    if (!(await confirmCustom(`Remove ${ids.length} downloaded song(s) from this computer? You can download them again.${note} Songs you made or changed are kept.`))) return

    history({ id: "SHOWS", oldData: { data: ids.map((id) => ({ id })) }, location: { page: "drawer" } })
    newToast(`Removed ${ids.length} song(s) from this computer.`)
}
