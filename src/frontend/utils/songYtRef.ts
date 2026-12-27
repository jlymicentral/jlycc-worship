// Per-song YouTube reference link helpers (stored on show.youtubeRef, NEVER in show.meta so it never prints on program output).
// Opens in system browser only (no embedded player that could be unmuted onto program/PA output).

export interface SongYtRef {
    url: string
    videoId: string
    title: string
    channel: string
    confirmed: boolean
}

export interface StoredSongYtRef {
    url: string
    title?: string
    channel?: string
    confirmed: boolean
}

const YT_ID_RE = /(?:youtube\.com\/(?:watch\?.*?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i
const RAW_ID_RE = /^[A-Za-z0-9_-]{11}$/

export function parseYoutubeVideoId(input: string): string {
    const s = String(input || "").trim()
    if (!s) return ""
    if (RAW_ID_RE.test(s)) return s
    const m = s.match(YT_ID_RE)
    return m ? m[1] : ""
}

export function buildCanonicalYtUrl(videoId: string): string {
    const id = parseYoutubeVideoId(videoId)
    return id ? `https://www.youtube.com/watch?v=${id}` : ""
}

// Reads from top-level show.youtubeRef (never writes to show.meta)
export function readSongYtRef(show: { youtubeRef?: StoredSongYtRef | null } | null | undefined): SongYtRef | null {
    const raw = show?.youtubeRef
    if (!raw || typeof raw !== "object") return null
    const videoId = parseYoutubeVideoId(raw.url || "")
    if (!videoId) return null
    return {
        url: buildCanonicalYtUrl(videoId),
        videoId,
        title: String(raw.title || "").trim(),
        channel: String(raw.channel || "").trim(),
        confirmed: raw.confirmed === true
    }
}

export function buildStoredSongYtRef(
    ref: { url: string; title?: string; channel?: string; confirmed: boolean } | null
): StoredSongYtRef | undefined {
    if (!ref) return undefined
    const videoId = parseYoutubeVideoId(ref.url)
    if (!videoId) return undefined
    return {
        url: buildCanonicalYtUrl(videoId),
        title: String(ref.title || "").trim().slice(0, 160),
        channel: String(ref.channel || "").trim().slice(0, 100),
        confirmed: Boolean(ref.confirmed)
    }
}
