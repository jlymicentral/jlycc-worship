import { uid } from "uid"
import type { ProjectShowRef } from "../../types/Projects"
import type { TrimmedShows } from "../../types/Show"
import { DEFAULT_LIVE_SHARE_BASE_URL } from "./liveShare"

export type ProgrammeItemType = "song" | "other"

export interface ProgrammeItem {
    time: string
    title: string
    type: ProgrammeItemType
    leader: string
    songTitle?: string
    songId?: string | null
    key?: string
    noteLights?: string
    noteSound?: string
    note?: string
}

export interface RemoteProgramme {
    id: string
    churchId?: string
    kind?: "sunday" | "recurring_event"
    eventId?: string | null
    date: string
    title: string
    items: ProgrammeItem[]
}

export interface MissingProgrammeSong {
    title: string
    key: string
    leader: string
    time: string
}

export interface ProgrammeMatchResult {
    projectShows: ProjectShowRef[]
    missingSongs: MissingProgrammeSong[]
    /** Maps project item index -> programme item index */
    projectToProgrammeIndex: number[]
    /** Maps matched showId -> programme item indices */
    showIdToProgrammeIndices: Record<string, number[]>
}

export interface LiveProgrammeState {
    items: ProgrammeItem[]
    current: number
}

export interface LoadedProgramme {
    projectId: string
    programmeId: string
    title: string
    date: string
    items: ProgrammeItem[]
    projectToProgrammeIndex: number[]
    showIdToProgrammeIndices: Record<string, number[]>
}

export interface FetchProgrammesOptions {
    baseUrl?: string
    fetchFn?: typeof fetch
    timeoutMs?: number
}

const DEFAULT_TIMEOUT_MS = 5000

export function normalizeSongTitle(title: string): string {
    return (title || "")
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
}

export async function fetchUpcomingProgrammes(
    deviceKey: string,
    options: FetchProgrammesOptions = {}
): Promise<{ ok: true; programmes: RemoteProgramme[] } | { ok: false; error: string }> {
    const trimmedKey = (deviceKey || "").trim()
    if (!trimmedKey) {
        return { ok: false, error: "Add your device key in Settings → Share first." }
    }
    const baseUrl = (options.baseUrl || DEFAULT_LIVE_SHARE_BASE_URL).replace(/\/+$/, "")
    const fetchFn = options.fetchFn || globalThis.fetch
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
        const res = await fetchFn(`${baseUrl}/api/programmes`, {
            method: "GET",
            headers: { "x-device-key": trimmedKey },
            signal: controller.signal
        })
        if (!res.ok) {
            const body = await res.json().catch(() => ({}))
            return { ok: false, error: (body as { error?: string })?.error || `Could not load programmes (${res.status}).` }
        }
        const data = (await res.json()) as { programmes?: RemoteProgramme[] }
        return { ok: true, programmes: Array.isArray(data?.programmes) ? data.programmes : [] }
    } catch (err: any) {
        return { ok: false, error: err?.name === "AbortError" ? "Programme server timed out." : "Could not reach programme server." }
    } finally {
        clearTimeout(timer)
    }
}

/**
 * Matches a remote programme's songs against the local library by title (exact case-insensitive,
 * then punctuation-normalized). Missing songs are listed and NEVER invented.
 */
export function matchProgrammeToLibrary(programme: RemoteProgramme, shows: TrimmedShows, makeId: () => string = () => uid()): ProgrammeMatchResult {
    const entries = Object.entries(shows || {})
        .filter(([, s]) => s && !s.private && s.name)
        .map(([id, s]) => ({
            id,
            lower: s.name.trim().toLowerCase(),
            norm: normalizeSongTitle(s.name)
        }))

    const projectShows: ProjectShowRef[] = []
    const missingSongs: MissingProgrammeSong[] = []
    const projectToProgrammeIndex: number[] = []
    const showIdToProgrammeIndices: Record<string, number[]> = {}

    for (let i = 0; i < (programme.items || []).length; i++) {
        const item = programme.items[i]
        if (item.type === "song") {
            const searchTitle = (item.songTitle || item.title || "").trim()
            const lower = searchTitle.toLowerCase()
            const norm = normalizeSongTitle(searchTitle)
            const matched =
                entries.find((e) => e.lower === lower) ||
                (norm ? entries.find((e) => e.norm === norm) : undefined)

            if (matched) {
                const ref: ProjectShowRef = {
                    id: matched.id,
                    type: "show",
                    ...(item.leader ? { singer: item.leader } : {}),
                    ...(item.key ? { key: item.key } : {})
                }
                projectShows.push(ref)
                projectToProgrammeIndex.push(i)
                if (!showIdToProgrammeIndices[matched.id]) showIdToProgrammeIndices[matched.id] = []
                showIdToProgrammeIndices[matched.id].push(i)
            } else {
                missingSongs.push({
                    title: searchTitle || "Untitled song",
                    key: item.key || "",
                    leader: item.leader || "",
                    time: item.time || ""
                })
            }
        } else {
            const label = [item.time, item.title].filter(Boolean).join(" · ") || "Item"
            projectShows.push({
                id: makeId(),
                type: "section",
                name: label,
                notes: [item.leader ? `Leader: ${item.leader}` : "", item.note || ""].filter(Boolean).join("\n")
            })
            projectToProgrammeIndex.push(i)
        }
    }

    return { projectShows, missingSongs, projectToProgrammeIndex, showIdToProgrammeIndices }
}

/**
 * Resolves the current programme item index from the live show or selected lineup position.
 */
export function resolveProgrammeCurrentIndex(
    loaded: LoadedProgramme | null,
    liveShowId: string | null,
    activeProjectIndex: number | undefined
): number {
    if (!loaded || !loaded.items.length) return 0
    if (typeof activeProjectIndex === "number" && activeProjectIndex >= 0 && activeProjectIndex < loaded.projectToProgrammeIndex.length) {
        const mapped = loaded.projectToProgrammeIndex[activeProjectIndex]
        if (typeof mapped === "number") return mapped
    }
    if (liveShowId && loaded.showIdToProgrammeIndices[liveShowId]?.length) {
        return loaded.showIdToProgrammeIndices[liveShowId][0]
    }
    return 0
}
