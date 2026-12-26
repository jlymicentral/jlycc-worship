// A service (project) must always hold a list of items. 0.8.0-0.9.5 could write a single item over that list
// ("+ Add to Service"), which broke the service list. These keep such a value out of the file and repair old damage.

type Projects = { [id: string]: any }
type ProjectData = { projects?: Projects; projectTemplates?: Projects; [key: string]: any }

const GROUPS = ["projects", "projectTemplates"] as const
const isObject = (value: any) => !!value && typeof value === "object" && !Array.isArray(value)
const isBroken = (project: any) => isObject(project) && !Array.isArray(project.shows)

/** The last good list, plus the item that replaced it (if it is not already there). */
function fixedShows(damaged: any, good: any): any[] {
    const list = Array.isArray(good) ? [...good] : []
    if (damaged?.id && !list.some((item) => item?.id === damaged.id)) list.push(damaged)
    return list
}

/** Before writing: never replace good services with a missing or non-list value. */
export function guardProjects<T extends ProjectData>(next: T, current: ProjectData): T {
    const result: ProjectData = { ...next }
    for (const group of GROUPS) {
        if (!isObject(result[group])) {
            result[group] = current?.[group] || {}
            continue
        }
        const items: Projects = { ...result[group] }
        for (const [id, project] of Object.entries(items)) {
            if (isBroken(project)) items[id] = { ...project, shows: fixedShows(project.shows, current?.[group]?.[id]?.shows) }
        }
        result[group] = items
    }
    return result as T
}

export function hasBrokenProjects(data: ProjectData) {
    return GROUPS.some((group) => Object.values(data?.[group] || {}).some(isBroken))
}

/** On load: take each broken service's list from the newest backup that still has it. */
export function recoverProjects<T extends ProjectData>(data: T, backups: ProjectData[]) {
    const restored: string[] = []
    const emptied: string[] = []
    const result: ProjectData = { ...data }
    for (const group of GROUPS) {
        const items: Projects = { ...(result[group] || {}) }
        for (const [id, project] of Object.entries(items)) {
            if (!isBroken(project)) continue
            const good = backups.map((backup) => backup?.[group]?.[id]?.shows).find(Array.isArray)
            ;(good ? restored : emptied).push(project.name || id)
            items[id] = { ...project, shows: fixedShows(project.shows, good) }
        }
        result[group] = items
    }
    return { data: result as T, restored, emptied }
}
