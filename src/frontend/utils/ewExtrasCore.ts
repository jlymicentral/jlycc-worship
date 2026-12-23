// Pure zero-dependency helpers for Lane 11 EW workflow extras.
// Testable directly under `node --test`.

export const MAX_RECENT_SCHEDULES = 10

export interface RecentScheduleEntry {
    id: string
    name: string
    openedAt: number
}

export interface StandaloneScheduleManifest {
    format: "my-worship-schedule"
    version: 1
    exportedAt: string
    project: { id: string; name: string; shows: Array<{ id: string; name?: string; type?: string }> }
    mediaFiles: string[]
}

export type ViewLayoutMode = "preview_live" | "combined" | "live_resource"
export type LogTopic = "video" | "powerpoint" | "autoreport" | "general"

export function normalizeRecentList(raw: unknown): RecentScheduleEntry[] {
    if (!Array.isArray(raw)) return []
    const seen = new Set<string>()
    const out: RecentScheduleEntry[] = []
    for (const item of raw) {
        if (!item || typeof item !== "object") continue
        const id = String((item as any).id || "").trim()
        const name = String((item as any).name || "Untitled Schedule").trim().slice(0, 120)
        const openedAt = Number((item as any).openedAt) || 0
        if (!id || seen.has(id)) continue
        seen.add(id)
        out.push({ id, name, openedAt })
        if (out.length >= MAX_RECENT_SCHEDULES) break
    }
    return out
}

export function addRecentSchedule(list: RecentScheduleEntry[], entry: { id: string; name: string }, nowMs = Date.now()): RecentScheduleEntry[] {
    const id = String(entry.id || "").trim()
    if (!id) return normalizeRecentList(list)
    const name = String(entry.name || "Untitled Schedule").trim().slice(0, 120)
    const filtered = normalizeRecentList(list).filter((item) => item.id !== id)
    return [{ id, name, openedAt: nowMs }, ...filtered].slice(0, MAX_RECENT_SCHEDULES)
}

export function buildStandaloneManifest(
    project: { id: string; name: string; shows?: Array<{ id: string; name?: string; type?: string }> },
    mediaFiles: string[] = [],
    nowIso = new Date().toISOString()
): StandaloneScheduleManifest {
    return {
        format: "my-worship-schedule",
        version: 1,
        exportedAt: nowIso,
        project: {
            id: String(project.id || ""),
            name: String(project.name || "Schedule"),
            shows: Array.isArray(project.shows) ? project.shows.map((s) => ({ id: s.id, name: s.name, type: s.type })) : []
        },
        mediaFiles: Array.from(new Set(mediaFiles.map((f) => String(f || "").trim()).filter(Boolean)))
    }
}

export function parseStandaloneManifest(rawJson: string): { ok: true; manifest: StandaloneScheduleManifest } | { ok: false; error: string } {
    try {
        const parsed = JSON.parse(rawJson)
        if (!parsed || typeof parsed !== "object") return { ok: false, error: "Invalid schedule file." }
        if (parsed.format !== "my-worship-schedule" || parsed.version !== 1) {
            return { ok: false, error: "Unsupported schedule format or version." }
        }
        if (!parsed.project || typeof parsed.project.id !== "string" || !parsed.project.id.trim()) {
            return { ok: false, error: "Missing project ID in schedule manifest." }
        }
        return {
            ok: true,
            manifest: {
                format: "my-worship-schedule",
                version: 1,
                exportedAt: String(parsed.exportedAt || ""),
                project: {
                    id: parsed.project.id,
                    name: String(parsed.project.name || "Imported Schedule"),
                    shows: Array.isArray(parsed.project.shows) ? parsed.project.shows : []
                },
                mediaFiles: Array.isArray(parsed.mediaFiles) ? parsed.mediaFiles.map((f: any) => String(f)) : []
            }
        }
    } catch {
        return { ok: false, error: "Schedule file is not valid JSON." }
    }
}

export function buildSearchKey(title: string, body = ""): string {
    return `${String(title || "")} ${String(body || "")}`
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]+/gu, " ")
        .replace(/\s+/g, " ")
        .trim()
}

export function rebuildSearchIndex(shows: Record<string, { name?: string; quickAccess?: { search?: string } }>): Record<string, string> {
    const index: Record<string, string> = {}
    for (const [id, show] of Object.entries(shows || {})) {
        index[id] = buildSearchKey(show?.name || "", show?.quickAccess?.search || "")
    }
    return index
}

export function getTroubleshootingContent(topic: LogTopic): { title: string; lines: string[] } {
    switch (topic) {
        case "video":
            return {
                title: "Video Codec Troubleshooting",
                lines: [
                    "1. Prefer H.264 (.mp4) with YUV420p pixel format for smooth live playback.",
                    "2. Avoid HEVC/H.265 on older GPUs without hardware decode.",
                    "3. Keep keyframe interval (GOP) short (12–30 frames) for instant mark jumps.",
                    "4. If a clip flickers on loop, enable In/Out Loop with a subtle fade."
                ]
            }
        case "powerpoint":
            return {
                title: "PowerPoint Troubleshooting",
                lines: [
                    "1. Use .pptx format (legacy .ppt files should be re-saved as .pptx).",
                    "2. Embedded fonts may substitute on machines without those fonts installed.",
                    "3. Complex slide animations convert as static slides; use My Worship transitions instead.",
                    "4. Import presentations directly from the Presentations tab or File > Open Schedule."
                ]
            }
        case "autoreport":
            return {
                title: "Offline Privacy & Reporting",
                lines: [
                    "My Worship operates offline-first. Automatic external crash reporting is disabled.",
                    "No sermon transcripts, songs, or presenter links leave this machine unless you explicitly share them.",
                    "Use File > Reports and Printing to export local summaries."
                ]
            }
        case "general":
        default:
            return {
                title: "General Troubleshooting Log",
                lines: [
                    "App: My Worship (offline-first build)",
                    "Remote Server: default port 5510 (LAN/hotspot pairing)",
                    "Presenter Share Server: default OFF, localhost port 8785 when enabled",
                    "Tip: Use Profiles > Utilities > Clear Thumbnail Cache if previews look stale.",
                    "Tip: Use Profiles > Utilities > Rebuild Search Keys if a newly imported song is missing from search."
                ]
            }
    }
}
