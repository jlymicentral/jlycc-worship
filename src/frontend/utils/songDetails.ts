import { get } from "svelte/store"
import { history } from "../components/helpers/history"
import { showsCache } from "../stores"

// Undo writes the previous value back, so there must be a real one ("" and false, never missing)
const EMPTY = { meta: {}, category: "", locked: false }

export function setSongDetail(id: string, key: keyof typeof EMPTY, value: any) {
    if (!get(showsCache)[id]) return
    showsCache.update((a) => {
        a[id] = { ...a[id], [key]: a[id][key] || EMPTY[key] }
        return a
    })
    history({ id: "UPDATE", oldData: { id }, newData: { key, data: value ?? EMPTY[key] }, location: { page: "show", id: "show_detail" } })
}
