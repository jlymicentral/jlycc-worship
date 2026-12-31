import { get, type Readable } from "svelte/store"
import { clone } from "../components/helpers/array"

/**
 * Calls onChange when a store's normalised content changes.
 * Normalising copies the whole store (every loaded song), so it is skipped while there are unsaved
 * changes anyway, and the baseline is taken again once everything is saved.
 */
export function watchChanges<T>(store: Readable<T>, saved: Readable<boolean>, normalise: (value: T) => unknown, onChange: () => void) {
    let initialized = false
    let last: string | undefined
    const snapshot = (value: T) => {
        try {
            return value ? JSON.stringify(normalise(clone(value))) : undefined
        } catch (err) {
            console.debug("Could not compare for unsaved changes:", err)
            return undefined
        }
    }

    store.subscribe((value) => {
        if (!initialized) return void (last = snapshot(value))
        if (!get(saved)) return
        const next = snapshot(value)
        if (next === undefined ? !!value : next === last) return
        last = next
        onChange()
    })
    saved.subscribe((isSaved) => {
        if (initialized && isSaved) last = snapshot(get(store))
    })
    initialized = true
}
