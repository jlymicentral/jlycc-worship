import { get } from "svelte/store"
import { uid } from "uid"
import { Main } from "../../../types/IPC/Main"
import { sendMain } from "../../IPC/main"
import { allOutputs, drawerTabsData, outputs, projects, scriptures, shows, special, version } from "../../stores"
import { clearStageMessage, sendQuickMessage } from "../chat/chat"
import { bibleFastEnter } from "../drawer/bible/bibleFast"
import { setDrawerTabData } from "../helpers/historyHelpers"
import { toggleOutputs } from "../helpers/output"
import { failSafeActive } from "../output/failSafe"
import type { API_add_song_to_service, API_get_songs, API_import_easyworship, API_import_songs_from_text, API_make_service, API_set_bible, API_set_church_info, API_set_output, API_set_stage_message, API_show_bible, API_trigger_failsafe } from "./api"
import { addToProject, createProject, createShow } from "./apiHelper"

// First-time setup actions for the REST API / MCP, so an AI assistant can set a church up in a few calls.
// Actions whose name starts with "get_" return data; the others only act.

const lower = (s: unknown) => String(s ?? "").trim().toLowerCase()
const findShowId = (name: string) => Object.entries(get(shows)).find(([id, s]) => id === name || lower(s.name) === lower(name))?.[0] || ""
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.map((a) => String(a ?? "").trim()).filter(Boolean) : [])


export function getStatus() {
    const info = get(special)
    return {
        version: get(version),
        church: { name: info.churchName || "", ccli: info.churchCCLI || "", logo: info.failSafe?.logo || "" },
        outputs: getOutputsList(),
        bibles: getBibles(),
        songs: Object.keys(get(shows)).length,
        services: Object.keys(get(projects)).length,
        failSafeActive: get(failSafeActive)
    }
}

export function setChurchInfo(data: API_set_church_info) {
    special.update((a) => {
        if (data.name !== undefined) a.churchName = String(data.name).trim()
        if (data.ccli !== undefined) a.churchCCLI = String(data.ccli).trim()
        // the church logo is the fail-safe cover picture
        if (data.logo !== undefined) a.failSafe = { ...(a.failSafe || {}), logo: String(data.logo) }
        return a
    })
}

// no folder = look in the usual EasyWorship places on this computer
export function importEasyWorship(data: API_import_easyworship = {}) {
    sendMain(Main.IMPORT_FILES, { id: "easyworship_auto", paths: data.folder ? [String(data.folder)] : [] })
}

export function importSongsFromText(data: API_import_songs_from_text) {
    for (const song of Array.isArray(data?.songs) ? data.songs : []) {
        if (!song?.title || !song?.lyrics) continue
        createShow({ name: String(song.title), text: String(song.lyrics), overwrite: false, addToProject: !!data.addToService })
    }
}

export function getOutputsList() {
    const all = { ...get(allOutputs), ...get(outputs) }
    return Object.entries(all).map(([id, o]: [string, any]) => ({ id, name: o.name || id, enabled: !!o.enabled, type: o.stageOutput ? "stage" : "audience" }))
}

export function setOutput(data: API_set_output) {
    if (!get(outputs)[data.id]) return
    if (data.name !== undefined) outputs.update((a) => ({ ...a, [data.id]: { ...a[data.id], name: String(data.name) } }))
    if (data.enabled !== undefined) toggleOutputs([data.id], { state: data.enabled })
}

export function getBibles() {
    const active = get(drawerTabsData).scripture?.activeSubTab || ""
    return Object.entries(get(scriptures)).map(([id, b]) => ({ id, name: b.customName || b.name, active: id === active }))
}

export function setBible(data: API_set_bible) {
    const entry = Object.entries(get(scriptures)).find(([id, b]) => id === data.id || lower(b.customName || b.name) === lower(data.name))
    if (entry) setDrawerTabData("scripture", entry[0])
}

export function setStageMessage(data: API_set_stage_message) {
    if (!String(data?.text ?? "").trim()) clearStageMessage()
    else sendQuickMessage(String(data.text))
}

export function triggerFailsafe(data: API_trigger_failsafe = {}) {
    failSafeActive.set(data.active ?? !get(failSafeActive))
}

export function showBible(data: API_show_bible) {
    return bibleFastEnter(String(data.reference ?? ""), data.live !== false)
}

export function getSongs(data: API_get_songs = {}) {
    const q = lower(data.query)
    const list = Object.entries(get(shows))
        .filter(([, s]) => !q || lower(s.name).includes(q))
        .map(([id, s]) => ({ id, name: s.name, category: s.category || "" }))
        .sort((a, b) => a.name.localeCompare(b.name))
    return list.slice(0, Math.min(Math.max(Number(data.limit) || 100, 1), 1000))
}

// service = project; the service is created when it does not exist yet
export function addSongToService(data: API_add_song_to_service) {
    const showId = findShowId(data.song)
    if (!showId) return
    const projectId = Object.entries(get(projects)).find(([, p]) => lower(p.name) === lower(data.service))?.[0]
    if (!projectId) return
    addToProject({ projectId, id: showId })
}

export function makeService(data: API_make_service) {
    const name = String(data?.name ?? "").trim()
    if (!name) return
    createProject({ name, id: uid() })
    const projectId = Object.entries(get(projects)).find(([, p]) => lower(p.name) === lower(name))?.[0]
    if (!projectId) return
    for (const item of strings(data.items)) addSongToService({ song: item, service: name })
}
