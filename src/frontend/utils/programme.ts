import { uid } from "uid"
import type { ProjectShowRef } from "../../types/Projects"
import type { TrimmedShows } from "../../types/Show"

export const DEFAULT_TEAM_PROGRAMME_BASE_URL = "https://myworship.jlycc.org"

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

interface TeamProgrammeSummary {
    id: string
    title: string
    date: string
    notes?: string
    itemCount?: number
}

interface TeamProgrammeDetailItem {
    id: string
    position: number
    songId: string | null
    title: string
    key?: string
    defaultKey?: string
    chordPro?: string
    groupNotes?: {
        singers?: string
        musicians?: string
        multimedia?: string
        sound?: string
        general?: string
    }
}

interface TeamProgrammeDetailResponse {
    team?: { id: string; name: string }
    service?: { id: string; title: string; date: string; notes?: string }
    items?: TeamProgrammeDetailItem[]
}

const DEFAULT_TIMEOUT_MS = 8000
const MAX_PROGRAMMES_TO_LOAD = 15

export function normalizeSongTitle(title: string): string {
    return (title || "")
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
}

function mapTeamDetailItem(it: TeamProgrammeDetailItem, index: number): ProgrammeItem {
    const gn = it.groupNotes || {}
    const combinedNotes = [
        gn.singers ? `Singers: ${gn.singers}` : "",
        gn.musicians ? `Musicians: ${gn.musicians}` : "",
        gn.general || ""
    ]
        .filter(Boolean)
        .join(" · ")
    const isSong = Boolean(it.songId)
    const title = (it.title || "").trim() || "Untitled"
    return {
        time: String(it.position ?? index + 1),
        title,
        type: isSong ? "song" : "other",
        leader: "",
        ...(isSong ? { songTitle: title } : {}),
        songId: it.songId || null,
        key: (it.key || it.defaultKey || "").trim(),
        ...(gn.multimedia ? { noteLights: gn.multimedia } : {}),
        ...(gn.sound ? { noteSound: gn.sound } : {}),
        ...(combinedNotes ? { note: combinedNotes } : {})
    }
}

export async function fetchUpcomingProgrammes(
    teamKey: string,
    options: FetchProgrammesOptions = {}
): Promise<{ ok: true; programmes: RemoteProgramme[] } | { ok: false; error: string }> {
    const trimmedKey = (teamKey || "").trim()
    if (!trimmedKey) {
        return { ok: false, error: "Add your Team Dashboard Read API key in Settings → Share first." }
    }
    const baseUrl = (options.baseUrl || DEFAULT_TEAM_PROGRAMME_BASE_URL).replace(/\/+$/, "")
    const fetchFn = options.fetchFn || globalThis.fetch
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    const headers = { "X-Team-Key": trimmedKey }
    try {
        const listRes = await fetchFn(`${baseUrl}/api/team/v1/programmes`, {
            method: "GET",
            headers,
            signal: controller.signal
        })
        if (!listRes.ok) {
            const body = await listRes.json().catch(() => ({}))
            return { ok: false, error: (body as { error?: string })?.error || `Could not load programmes (${listRes.status}).` }
        }
        const listData = (await listRes.json()) as { team?: { id: string; name: string }; programmes?: TeamProgrammeSummary[] }
        const summaries = Array.isArray(listData?.programmes) ? listData.programmes.slice(0, MAX_PROGRAMMES_TO_LOAD) : []
        const teamId = listData?.team?.id

        const detailed = await Promise.all(
            summaries.map(async (sum): Promise<RemoteProgramme> => {
                try {
                    const detailRes = await fetchFn(`${baseUrl}/api/team/v1/programmes/${encodeURIComponent(sum.id)}`, {
                        method: "GET",
                        headers,
                        signal: controller.signal
                    })
                    if (!detailRes.ok) {
                        return { id: sum.id, churchId: teamId, date: sum.date || "", title: sum.title || "Untitled", items: [] }
                    }
                    const detailData = (await detailRes.json()) as TeamProgrammeDetailResponse
                    const svc = detailData?.service
                    const items = Array.isArray(detailData?.items) ? detailData.items.map(mapTeamDetailItem) : []
                    return {
                        id: svc?.id || sum.id,
                        churchId: detailData?.team?.id || teamId,
                        date: svc?.date || sum.date || "",
                        title: svc?.title || sum.title || "Untitled",
                        items
                    }
                } catch {
                    return { id: sum.id, churchId: teamId, date: sum.date || "", title: sum.title || "Untitled", items: [] }
                }
            })
        )

        return { ok: true, programmes: detailed }
    } catch (err: any) {
        return { ok: false, error: err?.name === "AbortError" ? "Programme server timed out." : "Could not reach Team Dashboard." }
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

export async function fetchTeamInviteUrl(
    teamKey: string,
    options: { baseUrl?: string; fetchFn?: typeof fetch; timeoutMs?: number } = {}
): Promise<{ ok: true; teamName: string; inviteUrl: string } | { ok: false; error: string }> {
    const trimmedKey = (teamKey || "").trim()
    if (!trimmedKey) {
        return { ok: false, error: "Add your Team Dashboard Read API key in Settings → Share first." }
    }
    const baseUrl = (options.baseUrl || DEFAULT_TEAM_PROGRAMME_BASE_URL).replace(/\/+$/, "")
    const fetchFn = options.fetchFn || globalThis.fetch
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
        const res = await fetchFn(`${baseUrl}/api/team/v1/invite`, {
            method: "GET",
            headers: { "X-Team-Key": trimmedKey },
            signal: controller.signal
        })
        if (!res.ok) {
            const body = await res.json().catch(() => ({}))
            return { ok: false, error: (body as { error?: string })?.error || `Could not load portal invite link (${res.status}).` }
        }
        const data = (await res.json()) as { team?: { name?: string }; inviteUrl?: string }
        const inviteUrl = String(data?.inviteUrl || "").trim()
        if (!/^https?:\/\//i.test(inviteUrl)) {
            return { ok: false, error: "Invalid portal invite link returned by server." }
        }
        return { ok: true, teamName: String(data?.team?.name || "Team").trim() || "Team", inviteUrl }
    } catch (err: any) {
        return { ok: false, error: err?.name === "AbortError" ? "Team Dashboard timed out." : "Could not reach Team Dashboard." }
    } finally {
        clearTimeout(timer)
    }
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
