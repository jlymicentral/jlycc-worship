export interface PlaylistVideo {
    id: string
    name: string
}

const UNAVAILABLE_TITLES = new Set(["[private video]", "[deleted video]", "private video", "deleted video", "[unavailable video]"])
const USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
const MAX_PAGES = 50
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/
const MAX_TITLE = 200
const FETCH_TIMEOUT_MS = 15_000

/** Extract a YouTube playlist ID from a URL or bare playlist ID. */
export function extractPlaylistId(input: string): string {
    const trimmed = String(input || "").trim()
    if (!trimmed) return ""

    try {
        const url = new URL(trimmed)
        const host = url.hostname.replace(/^www\./, "").replace(/^m\./, "")
        if (host.endsWith("youtube.com") || host === "youtu.be") {
            const list = url.searchParams.get("list")?.trim() || ""
            if (/^[A-Za-z0-9_-]{10,}$/.test(list)) return list
        }
    } catch {
        // Not a URL; fall through to raw pattern / bare ID check.
    }

    const match = trimmed.match(/[?&]list=([A-Za-z0-9_-]{10,})/)
    if (match?.[1]) return match[1]
    if (/^[A-Za-z0-9_-]{12,}$/.test(trimmed)) return trimmed
    return ""
}

/** A link to one video (watch, youtu.be, shorts, live, embed), or null. A link inside a real playlist stays a playlist; "RD..." mixes cannot be listed, so they count as one video. */
export function parseSingleVideoLink(input: string): { id: string; short: boolean } | null {
    let url: URL
    try {
        const text = String(input || "").trim()
        url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`)
    } catch {
        return null
    }

    const host = url.hostname.replace(/^(www|m|music)\./, "")
    const [route, second] = url.pathname.split("/").filter(Boolean)
    let id = ""
    if (host === "youtu.be") id = route || ""
    else if (host === "youtube.com" || host === "youtube-nocookie.com") {
        if (route === "watch") id = url.searchParams.get("v") || ""
        else if (["shorts", "live", "embed"].includes(route)) id = second || ""
    }

    const list = url.searchParams.get("list") || ""
    if (!VIDEO_ID.test(id) || (list && !list.startsWith("RD"))) return null
    return { id, short: route === "shorts" }
}

/** Channel link (/@name, /channel/UC..., /c/name, /user/name) as its Videos tab URL, or "" if not a channel link. */
export function extractChannelVideosUrl(input: string): string {
    const match = String(input || "")
        .trim()
        .match(/^(?:https?:\/\/)?(?:www\.|m\.)?youtube\.com\/(@[\w.-]+|channel\/UC[\w-]{10,}|c\/[\w.-]+|user\/[\w.-]+)(?:[/?#]|$)/i)
    return match ? `https://www.youtube.com/${match[1]}/videos` : ""
}

function isUsableTitle(title: string): boolean {
    const normalized = title.trim().toLowerCase()
    return !!normalized && !UNAVAILABLE_TITLES.has(normalized)
}

function collectFromItems(items: any[]): { videos: PlaylistVideo[]; nextToken: string | null } {
    const videos: PlaylistVideo[] = []
    let nextToken: string | null = null

    for (const raw of items) {
        if (!raw || typeof raw !== "object") continue
        // channel Videos tab wraps each video in richItemRenderer
        const item = raw.richItemRenderer?.content || raw

        // Current YouTube playlist item renderer (2026+)
        const lvm = item.lockupViewModel
        if (lvm?.contentId && typeof lvm.contentId === "string") {
            const title = String(lvm.metadata?.lockupMetadataViewModel?.title?.content || "").trim()
            if (isUsableTitle(title)) videos.push({ id: lvm.contentId, name: title })
        }

        // Legacy playlistVideoRenderer
        const pvr = item.playlistVideoRenderer
        if (pvr?.videoId && typeof pvr.videoId === "string") {
            const title = String(pvr.title?.runs?.map((r: any) => r?.text || "").join("") || pvr.title?.simpleText || "").trim()
            if (pvr.isPlayable !== false && isUsableTitle(title)) videos.push({ id: pvr.videoId, name: title })
        }

        if (!nextToken) {
            const token = item.continuationItemViewModel?.continuationCommand?.innertubeCommand?.continuationCommand?.token || item.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token
            if (typeof token === "string" && token) nextToken = token
        }
    }

    return { videos, nextToken }
}

/** Parse either an initial ytInitialData object or a /youtubei/v1/browse continuation response. */
export function parsePlaylistPage(data: any): { videos: PlaylistVideo[]; nextToken: string | null; title?: string } {
    const title = data?.metadata?.playlistMetadataRenderer?.title || data?.metadata?.channelMetadataRenderer?.title

    // Continuation response
    const actions = data?.onResponseReceivedActions
    if (Array.isArray(actions)) {
        const items = actions.flatMap((a: any) => a?.appendContinuationItemsAction?.continuationItems || [])
        const { videos, nextToken } = collectFromItems(items)
        return { videos, nextToken, title }
    }

    // Initial page ytInitialData
    const tabs = data?.contents?.twoColumnBrowseResultsRenderer?.tabs || []
    const content = (tabs.find((t: any) => t?.tabRenderer?.selected) || tabs[0])?.tabRenderer?.content
    const grid = content?.richGridRenderer?.contents
    if (Array.isArray(grid)) return { ...collectFromItems(grid), title }

    const sections = content?.sectionListRenderer?.contents || []
    const videos: PlaylistVideo[] = []
    let nextToken: string | null = null

    for (const sec of sections) {
        const items = sec?.itemSectionRenderer?.contents
        const listContents = items?.[0]?.playlistVideoListRenderer?.contents
        const target = Array.isArray(listContents) ? listContents : Array.isArray(items) ? items : [sec]
        const parsed = collectFromItems(target)
        videos.push(...parsed.videos)
        if (!nextToken && parsed.nextToken) nextToken = parsed.nextToken
    }

    return { videos, nextToken, title }
}

/** Dedupe videos by video ID within the batch and against existing IDs. */
export function dedupePlaylistVideos(videos: PlaylistVideo[], existingIds: Iterable<string> = []): { added: PlaylistVideo[]; skipped: number } {
    const seen = new Set<string>(existingIds)
    const added: PlaylistVideo[] = []
    let skipped = 0

    for (const video of videos) {
        // page data is untrusted: only real 11-char video ids (a "PL..." playlist id is not one)
        const id = String(video.id || "").trim()
        const name = String(video.name || "")
            .trim()
            .slice(0, MAX_TITLE)
        if (!VIDEO_ID.test(id) || !name || seen.has(id)) {
            skipped++
            continue
        }
        seen.add(id)
        added.push({ id, name })
    }

    return { added, skipped }
}

/** Fetch all public videos in a YouTube playlist or channel (Videos tab) without an API key, following continuation tokens. */
export async function fetchYouTubePlaylist(input: string): Promise<{ playlistId?: string; title?: string; videos?: PlaylistVideo[]; skipped?: number; error?: string }> {
    const playlistId = extractPlaylistId(input)
    const pageUrl = playlistId ? `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}` : extractChannelVideosUrl(input)
    if (!pageUrl) return { error: "Invalid YouTube playlist or channel link." }

    try {
        const res = await fetch(pageUrl, {
            headers: { "User-Agent": USER_AGENT, "Accept-Language": "en-US,en;q=0.9" },
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
        })
        if (!res.ok) return { error: `Could not load playlist (HTTP ${res.status}).` }

        const html = await res.text()
        const dataMatch = html.match(/var ytInitialData = (\{.+?\});<\/script>/)
        if (!dataMatch?.[1]) return { error: "Could not read playlist data from YouTube." }

        const apiKey = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1] || ""
        const clientVersion = html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1] || "2.20261222.00.00"

        const initial = parsePlaylistPage(JSON.parse(dataMatch[1]))
        const rawVideos: PlaylistVideo[] = [...initial.videos]
        let nextToken = initial.nextToken
        let pages = 1

        while (nextToken && apiKey && pages < MAX_PAGES) {
            const contRes = await fetch(`https://www.youtube.com/youtubei/v1/browse?key=${encodeURIComponent(apiKey)}`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "User-Agent": USER_AGENT,
                    "X-YouTube-Client-Name": "1",
                    "X-YouTube-Client-Version": clientVersion
                },
                body: JSON.stringify({
                    context: { client: { clientName: "WEB", clientVersion, hl: "en", gl: "US" } },
                    continuation: nextToken
                }),
                signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
            })
            if (!contRes.ok) return { error: `Could not load playlist page ${pages + 1} (HTTP ${contRes.status}).` }

            const page = parsePlaylistPage(await contRes.json())
            if (!page.videos.length && !page.nextToken) break
            rawVideos.push(...page.videos)
            nextToken = page.nextToken
            pages++
        }

        const { added, skipped } = dedupePlaylistVideos(rawVideos)
        if (!added.length) return { error: "No available videos found in this playlist." }

        return { playlistId: playlistId || undefined, title: initial.title, videos: added, skipped }
    } catch (error: any) {
        const msg = error?.name === "TimeoutError" ? "Timed out while loading the YouTube playlist." : "Could not reach YouTube. Check your connection and try again."
        return { error: msg }
    }
}
