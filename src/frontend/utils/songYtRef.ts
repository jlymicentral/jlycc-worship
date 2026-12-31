// Per-song YouTube reference link helpers (stored on show.youtubeRef, NEVER in show.meta so it never prints on program output).
// Plays in its own small window (electron/utils/ytPopup) or the system browser, never inside an output.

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

// anchored on the host: a youtube.com inside another site's address does not count
const YT_ID_RE = /^(?:https?:\/\/)?(?:(?:www|m|music)\.)?(?:youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/i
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

export function buildStoredSongYtRef(ref: { url: string; title?: string; channel?: string; confirmed: boolean } | null): StoredSongYtRef | undefined {
    if (!ref) return undefined
    const videoId = parseYoutubeVideoId(ref.url)
    if (!videoId) return undefined
    return {
        url: buildCanonicalYtUrl(videoId),
        title: String(ref.title || "")
            .trim()
            .slice(0, 160),
        channel: String(ref.channel || "")
            .trim()
            .slice(0, 100),
        confirmed: Boolean(ref.confirmed)
    }
}

// Per-song rehearsal links (YouTube / MP3 / audio reference URLs), stored on top-level show.rehearsalLinks (never show.meta).
export interface RehearsalLink {
    url: string
    label: string
}

export function normalizeRehearsalUrl(input: string): string {
    const raw = String(input || "").trim()
    if (!raw) return ""
    try {
        const parsed = new URL(raw)
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return ""
        return parsed.href
    } catch {
        return ""
    }
}

export function readRehearsalLinks(show: { rehearsalLinks?: RehearsalLink[] | null } | null | undefined): RehearsalLink[] {
    const list = show?.rehearsalLinks
    if (!Array.isArray(list)) return []
    const out: RehearsalLink[] = []
    const seen = new Set<string>()
    for (const item of list) {
        const url = normalizeRehearsalUrl(item?.url || "")
        if (!url || seen.has(url)) continue
        seen.add(url)
        const label =
            String(item?.label || "")
                .trim()
                .slice(0, 120) || defaultRehearsalLabel(url)
        out.push({ url, label })
    }
    return out
}

function defaultRehearsalLabel(url: string): string {
    if (/youtube\.com|youtu\.be/i.test(url)) return "YouTube"
    if (/\.mp3(\?|$)/i.test(url)) return "MP3"
    if (/\.wav(\?|$)/i.test(url)) return "WAV"
    try {
        return new URL(url).hostname.replace(/^www\./, "")
    } catch {
        return "Link"
    }
}

export function addRehearsalLink(existing: RehearsalLink[], rawUrl: string, rawLabel = ""): RehearsalLink[] | null {
    const url = normalizeRehearsalUrl(rawUrl)
    if (!url) return null
    if (existing.some((l) => l.url === url)) return existing
    const label =
        String(rawLabel || "")
            .trim()
            .slice(0, 120) || defaultRehearsalLabel(url)
    return [...existing, { url, label }]
}

export function removeRehearsalLink(existing: RehearsalLink[], index: number): RehearsalLink[] {
    return existing.filter((_, i) => i !== index)
}
