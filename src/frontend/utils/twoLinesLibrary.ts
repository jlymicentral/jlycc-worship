import { get } from "svelte/store"
import { Main } from "../../types/IPC/Main"
import type { Show } from "../../types/Show"
import { loadShows } from "../components/helpers/setShow"
import { requestMain, sendMain } from "../IPC/main"
import { categories, shows, showsCache } from "../stores"
import { backupOf, planTwoLines, planUndo, type TwoLineBackup } from "../show/twoLines"
import { newToast } from "./common"
import { confirmCustom } from "./popup"
import { save } from "./save"

async function load(ids: string[]) {
    await loadShows(ids)
    const cache = get(showsCache)
    return Object.fromEntries(ids.filter((id) => cache[id]).map((id) => [id, cache[id]]))
}

function write(list: { id: string; show: Show }[]) {
    showsCache.update((a) => {
        list.forEach(({ id, show }) => (a[id] = { ...show, timestamps: { ...show.timestamps, modified: Date.now() } }))
        return a
    })
    save()
}

export async function splitLibrary() {
    const ids = Object.keys(get(shows))
    const library = await load(ids)
    const changes = planTwoLines(library, get(categories))
    const unread = ids.length - Object.keys(library).length
    const note = unread ? ` (${unread} could not be read)` : ""

    if (!changes.length) return newToast(`All songs already have 2 lines per slide${note}`)
    if (!(await confirmCustom(`${changes.length} song(s) will be split to 2 lines per slide${note}. A backup is saved first, and you can undo this.`))) return

    const result = await requestMain(Main.TWO_LINES_BACKUP, { content: JSON.stringify(backupOf(changes)) })
    if (!result?.path) return newToast("Backup failed, no song was changed")

    write(changes.map((a) => ({ id: a.id, show: a.after })))
    newToast(`${changes.length} song(s) split to 2 lines`)
}

export async function undoSplitLibrary() {
    const result = await requestMain(Main.TWO_LINES_BACKUP, {})
    if (!result?.content) return newToast("There is no 2-line split to undo")

    const backup: TwoLineBackup[] = JSON.parse(result.content)
    const { restore, skipped } = planUndo(await load(backup.map((a) => a.id)), backup)
    const note = skipped ? ` ${skipped} changed since the split (or missing) and will be left as is.` : ""

    if (!restore.length) return newToast(`Nothing to undo.${note}`)
    if (!(await confirmCustom(`${restore.length} song(s) will be put back as before the split.${note}`))) return

    write(restore)
    sendMain(Main.TWO_LINES_BACKUP, { done: result.path })
    newToast(`${restore.length} song(s) restored`)
}
