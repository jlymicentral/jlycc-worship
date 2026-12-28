import { get, writable } from "svelte/store"
import { uid } from "uid"
import { Main } from "../../types/IPC/Main"
import { requestMain } from "../IPC/main"
import { activeProject, activeShow, projects, projectView, shows, special } from "../stores"
import {
    DEFAULT_TEAM_PROGRAMME_BASE_URL,
    fetchUpcomingProgrammes,
    matchProgrammeToLibrary,
    resolveProgrammeCurrentIndex,
    type LiveProgrammeState,
    type LoadedProgramme,
    type MissingProgrammeSong,
    type RemoteProgramme
} from "./programme"

export const activeProgramme = writable<LoadedProgramme | null>(null)

export async function loadUpcomingProgrammes() {
    const teamKey = String((await requestMain(Main.TEAM_PROGRAMME_GET_KEY).catch(() => "")) || "")
    const baseUrl = String(get(special)?.teamProgrammeBaseUrl || DEFAULT_TEAM_PROGRAMME_BASE_URL).trim() || DEFAULT_TEAM_PROGRAMME_BASE_URL
    return fetchUpcomingProgrammes(teamKey, { baseUrl })
}

export function openProgrammeAsService(programme: RemoteProgramme): { projectId: string; missingSongs: MissingProgrammeSong[] } {
    const matched = matchProgrammeToLibrary(programme, get(shows))
    const projectId = uid()
    const now = Date.now()
    const name = programme.date ? `${programme.title} (${programme.date})` : programme.title

    projects.update((all) => {
        all[projectId] = {
            name,
            created: now,
            modified: now,
            used: now,
            parent: "/",
            shows: matched.projectShows
        }
        return all
    })

    activeProject.set(projectId)
    projectView.set(false)
    activeProgramme.set({
        projectId,
        programmeId: programme.id,
        title: programme.title,
        date: programme.date,
        items: programme.items,
        projectToProgrammeIndex: matched.projectToProgrammeIndex,
        showIdToProgrammeIndices: matched.showIdToProgrammeIndices
    })

    return { projectId, missingSongs: matched.missingSongs }
}

export function readActiveLiveProgramme(liveShowId: string | null): LiveProgrammeState | undefined {
    const loaded = get(activeProgramme)
    if (!loaded || loaded.projectId !== get(activeProject)) return undefined
    const current = resolveProgrammeCurrentIndex(loaded, liveShowId, get(activeShow)?.index)
    return { items: loaded.items, current }
}
