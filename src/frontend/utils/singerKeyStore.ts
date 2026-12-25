import { get } from "svelte/store"
import type { ProjectShowRef } from "../../types/Projects"
import type { Show } from "../../types/Show"
import { activeProject, projects, showsCache, special } from "../stores"
import { getTransposedShowPayload, recallSingerKey, rememberSingerKey, type SingerKeyMap, type TransposedShowPayload } from "./singerKey"

export function getSingerKeyMap(): SingerKeyMap {
    return (get(special)?.singerKeys as SingerKeyMap) || {}
}

export function findProjectItemRef(showId: string, projectIndex?: number, projectId?: string | null): ProjectShowRef | undefined {
    const pid = projectId ?? get(activeProject)
    if (!pid) return undefined
    const items = get(projects)[pid]?.shows || []
    if (typeof projectIndex === "number" && projectIndex >= 0 && items[projectIndex]?.id === showId) {
        return items[projectIndex]
    }
    return items.find((item) => item.id === showId)
}

export function getShowTransposedForProject(show: Show | null | undefined, showId: string, projectIndex?: number, projectId?: string | null): TransposedShowPayload {
    const ref = findProjectItemRef(showId, projectIndex, projectId)
    const singerKeyMap = getSingerKeyMap()
    return getTransposedShowPayload(show, {
        showId,
        singer: ref?.singer,
        targetKey: ref?.key,
        singerKeyMap
    })
}

export function setLineupSinger(projectId: string, index: number, showId: string, singer: string) {
    const trimmed = singer.trim()
    const recalled = recallSingerKey(getSingerKeyMap(), trimmed, showId)
    projects.update((all) => {
        const item = all[projectId]?.shows?.[index]
        if (!item) return all
        item.singer = trimmed || undefined
        if (recalled) item.key = recalled
        return all
    })
}

export function setLineupKey(projectId: string, index: number, showId: string, key: string) {
    const trimmed = key.trim()
    let currentSinger = ""
    projects.update((all) => {
        const item = all[projectId]?.shows?.[index]
        if (!item) return all
        currentSinger = item.singer || ""
        item.key = trimmed || undefined
        return all
    })
    if (currentSinger && trimmed) {
        special.update((s) => ({
            ...s,
            singerKeys: rememberSingerKey(s.singerKeys as SingerKeyMap, currentSinger, showId, trimmed)
        }))
    }
}

export function getOriginalSongKey(showId: string): string {
    return (get(showsCache)[showId]?.meta?.key || "").trim()
}
