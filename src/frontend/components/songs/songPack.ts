// Imports song packs: the "Add song pack" button, and .mwpack files opened from the file manager.
import { get } from "svelte/store"
import { uid } from "uid"
import { Main } from "../../../types/IPC/Main"
import { importShow } from "../../converters/importHelpers"
import { requestMain } from "../../IPC/main"
import { activePopup, categories, shows } from "../../stores"
import { newToast, wait } from "../../utils/common"
import { localSongTitleKeys, newSongs } from "../../utils/songs"

let ready = false
let queue: Promise<unknown> = Promise.resolve()

/** Called once the library has loaded: packs that started the app are waiting. */
export function startSongPacks() {
    ready = true
    return openPendingPacks()
}

export function openPendingPacks() {
    if (!ready) return
    return run(async () => {
        // an import closes the open popup, so let the first-run setup finish
        while (get(activePopup) === "initialize") await wait(500)
        while (await importPack(false));
    })
}

export const addSongPack = () => run(() => importPack(true))

// one at a time, so each pack is compared with the songs of the one before
function run(task: () => Promise<unknown>) {
    queue = queue.then(task).catch((err) => {
        console.error(err)
        newToast("Could not add the song pack.")
    })
    return queue
}

async function importPack(choose: boolean): Promise<boolean> {
    // the file dialog can stay open for a long time
    const res = await requestMain(Main.SONG_PACK, { choose }, undefined, choose ? 3600000 : 60000)
    if (res?.error) newToast(res.error)
    if (!res?.songs) return !!res?.error

    const fresh = newSongs(res.songs, localSongTitleKeys(get(shows), get(categories)))
    const used = new Set(Object.keys(get(shows)))
    const files = fresh.map((song) => {
        const id = used.has(song.id) ? uid() : song.id
        used.add(id)
        return { content: JSON.stringify([id, song.show]), name: `${song.name}.show` }
    })
    if (files.length) await importShow(files, { suppressFinishedToast: true })

    const skipped = res.songs.length - fresh.length
    newToast(`Song pack: ${fresh.length} added, ${skipped} already in Songs${res.invalid ? `, ${res.invalid} invalid` : ""}.`)
    return true
}
