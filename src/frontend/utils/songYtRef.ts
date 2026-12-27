// Per-song YouTube reference link helpers (operator-only, strictly muted preview, never auto-confirmed).

export interface SongYtRef {
    url: string
    videoId: string
    title: string
    channel: string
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

// Always mute=1 on youtube-nocookie.com: Electron cannot setSinkId on cross-origin iframes,
// so operator preview stays strictly muted and can NEVER bleed into PA / program / stream.
export function buildMutedEmbedUrl(videoId: string): string {
    const id = parseYoutubeVideoId(videoId)
    if (!id) return ""
    return `https://www.youtube-nocookie.com/embed/${id}?mute=1&autoplay=0&controls=1&rel=0&modestbranding=1`
}

export function readSongYtRef(meta: Record<string, any> | null | undefined): SongYtRef | null {
    if (!meta || typeof meta !== "object") return null
    const videoId = parseYoutubeVideoId(meta.youtubeRefUrl || "")
    if (!videoId) return null
    return {
        url: buildCanonicalYtUrl(videoId),
        videoId,
        title: String(meta.youtubeRefTitle || "").trim(),
        channel: String(meta.youtubeRefChannel || "").trim(),
        confirmed: meta.youtubeRefConfirmed === "1" || meta.youtubeRefConfirmed === true
    }
}

export function writeSongYtRefMeta(
    meta: Record<string, any> | null | undefined,
    ref: { url: string; title?: string; channel?: string; confirmed: boolean } | null
): Record<string, any> {
    const next = { ...(meta || {}) }
    if (!ref) {
        delete next.youtubeRefUrl
        delete next.youtubeRefTitle
        delete next.youtubeRefChannel
        delete next.youtubeRefConfirmed
        return next
    }
    const videoId = parseYoutubeVideoId(ref.url)
    if (!videoId) return next
    next.youtubeRefUrl = buildCanonicalYtUrl(videoId)
    next.youtubeRefTitle = String(ref.title || "").trim().slice(0, 160)
    next.youtubeRefChannel = String(ref.channel || "").trim().slice(0, 100)
    // Never auto-confirmed: must be explicitly set true by operator action
    next.youtubeRefConfirmed = ref.confirmed ? "1" : "0"
    return next
}
