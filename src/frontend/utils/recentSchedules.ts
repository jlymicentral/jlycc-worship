import { get } from "svelte/store"
import { activeProject, projects } from "../stores"
import { addRecentSchedule, normalizeRecentList } from "./ewExtrasCore"

const KEY = "mw_recent_schedules"

export function readRecentSchedules() {
    try {
        return normalizeRecentList(JSON.parse(localStorage.getItem(KEY) || "[]"))
    } catch (err) {
        console.warn("Recent schedules are not readable:", err)
        return []
    }
}

export function rememberSchedule(id: string) {
    const name = get(projects)[id]?.name
    if (!name) return
    try {
        localStorage.setItem(KEY, JSON.stringify(addRecentSchedule(readRecentSchedules(), { id, name })))
    } catch (err) {
        console.warn("Could not remember the recent schedule:", err)
    }
}

/** Call once at start. A new service gets its name just after it becomes active, so wait a tick. */
export const trackRecentSchedules = () => activeProject.subscribe((id) => id && setTimeout(() => rememberSchedule(id), 500))
