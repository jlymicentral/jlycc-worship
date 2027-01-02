import { get } from "svelte/store"
import { STAGE } from "../../types/Channels"
import type { ProjectShowRef } from "../../types/Projects"
import type { Show } from "../../types/Show"
import { activeProject, projects, showsCache, special } from "../stores"
import { transposeFullChord } from "./chordTranspose"
import { send } from "./request"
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
        singerKeyMap,
        offset: get(special)?.songTranspose?.[showId]
    })
}

/** Moves the song's key for every screen that shows chords (0 = back to the original). The saved show is not touched. */
export function shiftSongKey(showId: string, step: number) {
    const show = get(showsCache)[showId]
    const current = getShowTransposedForProject(show, showId).semitones
    const next = step ? (current + step) % 12 : 0

    special.update((s) => {
        const songTranspose = { ...(s.songTranspose || {}) }
        if (next) songTranspose[showId] = next
        else delete songTranspose[showId]
        return { ...s, songTranspose }
    })

    // a line-up or singer key would win over the song's: move it too
    const pid = get(activeProject)
    const index = pid ? (get(projects)[pid]?.shows || []).findIndex((a) => a.id === showId) : -1
    const ref = index < 0 ? undefined : get(projects)[pid!].shows[index]
    const original = getOriginalSongKey(showId)
    if (ref && (ref.key || ref.singer) && original) setLineupKey(pid!, index, showId, next ? transposeFullChord(original, next, next > 0) : original)

    // phones on the Stage view
    const payload = getShowTransposedForProject(show, showId)
    if (show) send(STAGE, ["SHOW_DATA"], { id: showId, show: { ...show, slides: payload.slides, meta: { ...show.meta, key: payload.key } }, key: payload.key })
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
