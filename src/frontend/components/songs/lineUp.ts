import { get } from "svelte/store"
import { uid } from "uid"
import { activeProject, projects, projectView, shows, activePopup, popupData, showsCache } from "../../stores"
import { newToast } from "../../utils/common"
import { twoLineShow } from "../../show/twoLines"
import { withSongFont, withSongLook, type SongFont, type SongLook } from "../../show/songFont"
import { formatText } from "../show/formatTextEditor"
import { history } from "../helpers/history"
import type { emptySong } from "./songsView"

const openProject = () => get(projects)[get(activeProject) || ""]

/** Adds a song to the open line-up, creating a line-up first when none is open. */
export function addToLineUp(showId: string) {
    if (!openProject()) {
        const projectId = uid()
        history({ id: "UPDATE", oldData: { id: projectId }, location: { page: "show", id: "project" } })
        activeProject.set(projectId)
        projectView.set(false)
    }
    const items = openProject()?.shows || []
    if (items.some((a) => a.id === showId)) return
    history({ id: "UPDATE", newData: { key: "shows", data: [...items, { id: showId }] }, oldData: { id: get(activeProject)! }, location: { page: "show", id: "project_ref" } })
}

export function announceSaved(showId: string, createLineUp = false) {
    const name = get(shows)[showId]?.name || "the song"
    if (!openProject() && !createLineUp) return newToast(`Saved ${name}. No line-up is open: press "Create line-up and add".`)
    addToLineUp(showId)
    newToast(`Saved ${name} and added it to the line-up.`)
}

function update(showId: string, key: string, data: any) {
    history({ id: "UPDATE", newData: { key, data }, oldData: { id: showId }, location: { page: "show", id: "show_key" } })
}

/** The one place to preview and apply a song's font, style and animation. */
export function openSongStyle(id: string) {
    popupData.set({ id })
    activePopup.set("song_style")
}

/** Font, size and color for every slide of a saved song (undoable). */
export function applySongFont(showId: string, font: SongFont | null | undefined) {
    const show = get(showsCache)[showId]
    // undefined: nothing chosen; null: back to the screen look
    if (!show || show.locked || font === undefined || (!font && !show.settings?.songFont)) return
    const next = withSongFont(show, font)
    update(showId, "slides", next.slides)
    update(showId, "settings", next.settings)
}

export function applySongLook(showId: string, look: SongLook) {
    const show = get(showsCache)[showId]
    if (!show || show.locked || (!look.background && !look.media && !look.transition)) return
    const next = withSongLook(show, look, uid())
    for (const key of ["slides", "media", "layouts"] as const) update(showId, key, next[key])
}

export function setLinesPerSlide(showId: string, linesPerSlide: number) {
    const show = get(showsCache)[showId]
    if (!show || show.locked) return
    const next = twoLineShow({ ...show, settings: { ...show.settings, linesPerSlide } }).show
    update(showId, "settings", { ...show.settings, linesPerSlide })
    update(showId, "slides", next.slides)
    update(showId, "layouts", next.layouts)
}

export function setSongDetails(showId: string, details: { name: string; author: string; CCLI: string; key: string; BPM?: string; time?: string }) {
    const show = get(showsCache)[showId]
    if (!show) return
    const { name, ...meta } = details
    if (name && name !== show.name) update(showId, "name", name)
    update(showId, "meta", { ...show.meta, title: name || show.name, ...meta })
}

export function setSongAudio(showId: string, audio: { path: string; name: string } | null) {
    if (get(showsCache)[showId]) update(showId, "referenceAudio", audio)
}

/** Saves the edit dialog. Only what changed is written, so chords, backgrounds and slide breaks stay. */
export function saveSongEdit(edit: ReturnType<typeof emptySong>, lyrics: string) {
    const id = edit.editId
    if (edit.lyrics.trim() !== edit.original.trim()) formatText(lyrics, id)
    setSongDetails(id, { name: edit.title.trim(), author: edit.artist.trim(), CCLI: edit.ccli.trim(), key: edit.key.trim() })
    if (edit.linesChanged) setLinesPerSlide(id, edit.linesPerSlide)
    if (JSON.stringify(edit.font) !== edit.fontLoaded) applySongFont(id, edit.font)
    applySongLook(id, edit.look)
    if (JSON.stringify(edit.audio) !== JSON.stringify(get(showsCache)[id]?.referenceAudio || null)) setSongAudio(id, edit.audio)
}
