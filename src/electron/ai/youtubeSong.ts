import { fetchRequest } from "../utils/requests"
import { getAiKey } from "./setup/aiKeys"
import { GOOGLE_DEFAULT_MODEL } from "./llm/providerRouter"

export interface YtSearchResult {
    videoId: string
    title: string
    channel: string
    duration: string
    thumbnail: string
    url: string
}

export interface YtExtractResult {
    ok: boolean
    videoId?: string
    title?: string
    channel?: string
    lyrics?: string
    source?: "captions" | "gemini"
    error?: string
}

const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/
const YT_URL_RE = /(?:youtube\.com\/(?:watch\?.*?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

export function extractYouTubeVideoId(input: string): string | null {
    const trimmed = (input || "").trim()
    if (!trimmed) return null
    if (YT_ID_RE.test(trimmed)) return trimmed
    const m = trimmed.match(YT_URL_RE)
    return m ? m[1] : null
}

function extractAssignedJson(html: string, marker: string): any {
    const idx = html.indexOf(marker)
    if (idx === -1) return null
    const start = html.indexOf("{", idx + marker.length)
    if (start === -1) return null
    let depth = 0
    let inStr = false
    let esc = false
    for (let i = start; i < html.length; i++) {
        const ch = html[i]
        if (inStr) {
            if (esc) esc = false
            else if (ch === "\\") esc = true
            else if (ch === '"') inStr = false
        } else {
            if (ch === '"') inStr = true
            else if (ch === "{") depth++
            else if (ch === "}") {
                depth--
                if (depth === 0) {
                    try {
                        return JSON.parse(html.slice(start, i + 1))
                    } catch {
                        return null
                    }
                }
            }
        }
    }
    return null
}

function readRunsText(obj: any): string {
    if (!obj) return ""
    if (typeof obj.simpleText === "string") return obj.simpleText
    if (Array.isArray(obj.runs)) return obj.runs.map((r: any) => r?.text || "").join("")
    return ""
}

/**
 * Pure parser for YouTube public search HTML (`ytInitialData`).
 * Needs no API key or paid service; called only on explicit operator action (never per keystroke).
 */
export function parseYouTubeSearchHtml(html: string, limit = 6): YtSearchResult[] {
    const data = extractAssignedJson(html, "var ytInitialData =") || extractAssignedJson(html, "window[\"ytInitialData\"] =")
    if (!data) return []

    const results: YtSearchResult[] = []
    const seen = new Set<string>()

    function walk(node: any) {
        if (!node || typeof node !== "object" || results.length >= limit) return
        if (node.videoRenderer && typeof node.videoRenderer === "object") {
            const v = node.videoRenderer
            const videoId = v.videoId
            if (typeof videoId === "string" && YT_ID_RE.test(videoId) && !seen.has(videoId)) {
                seen.add(videoId)
                const title = readRunsText(v.title)
                const channel = readRunsText(v.ownerText) || readRunsText(v.longBylineText) || readRunsText(v.shortBylineText)
                const duration = readRunsText(v.lengthText) || "LIVE"
                const thumb = v.thumbnail?.thumbnails?.[0]?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
                if (title) {
                    results.push({
                        videoId,
                        title,
                        channel: channel || "Unknown channel",
                        duration,
                        thumbnail: thumb,
                        url: `https://www.youtube.com/watch?v=${videoId}`
                    })
                }
            }
            return
        }
        if (Array.isArray(node)) {
            for (const item of node) walk(item)
        } else {
            for (const val of Object.values(node)) walk(val)
        }
    }

    walk(data)
    return results
}

export async function searchYouTubeSongs(query: string): Promise<{ ok: boolean; results?: YtSearchResult[]; error?: string }> {
    const q = (query || "").trim()
    if (!q) return { ok: false, error: "Enter a song title or lyric line to search YouTube." }

    try {
        const { data } = await fetchRequest<string>(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&hl=en`, {
            method: "GET",
            headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" },
            timeout: 12000
        })
        const results = parseYouTubeSearchHtml(typeof data === "string" ? data : "", 6)
        if (!results.length) {
            return { ok: false, error: "No YouTube videos found for that query (or YouTube blocked the search). Try pasting a YouTube link directly." }
        }
        return { ok: true, results }
    } catch (err: any) {
        return { ok: false, error: `Could not search YouTube: ${err?.message || "network error"}` }
    }
}

export function parseWatchPagePlayerResponse(html: string): {
    status: string
    reason: string
    title: string
    channel: string
    captionTracks: { baseUrl: string; languageCode: string; kind?: string }[]
} | null {
    const pr = extractAssignedJson(html, "var ytInitialPlayerResponse =") || extractAssignedJson(html, "ytInitialPlayerResponse =")
    if (!pr) return null
    const playability = pr.playabilityStatus || {}
    const details = pr.videoDetails || {}
    const tracks = pr.captions?.playerCaptionsTracklistRenderer?.captionTracks
    return {
        status: String(playability.status || ""),
        reason: String(playability.reason || ""),
        title: String(details.title || ""),
        channel: String(details.author || ""),
        captionTracks: Array.isArray(tracks)
            ? tracks
                  .filter((t: any) => typeof t?.baseUrl === "string")
                  .map((t: any) => ({ baseUrl: t.baseUrl, languageCode: String(t.languageCode || ""), kind: t.kind }))
            : []
    }
}

function decodeHtmlEntities(s: string): string {
    return s
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCharCode(parseInt(h, 16)))
        .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
}

const CAPTION_JUNK_RE = /(?:\[|\()\s*(?:music|applause|laughter|cheering|singing|instrumental|crowd|audience)\s*(?:\]|\))/gi
const LEADING_TS_RE = /^(?:\[?\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?\]?\s*[-–—]?\s*)+/

function normLine(s: string): string {
    return s
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, "")
        .replace(/\s+/g, " ")
        .trim()
}

/** Parse YouTube timedtext XML captions (both <text> and srv3 <p> formats) into clean stanza lines. */
export function parseCaptionXml(xml: string): string {
    if (!xml || typeof xml !== "string") return ""
    const rawItems: string[] = []
    const textRe = /<text[^>]*>([\s\S]*?)<\/text>/gi
    let m: RegExpExecArray | null
    while ((m = textRe.exec(xml))) rawItems.push(m[1])
    if (!rawItems.length) {
        const pRe = /<p\b[^>]*>([\s\S]*?)<\/p>/gi
        while ((m = pRe.exec(xml))) rawItems.push(m[1])
    }

    const lines: string[] = []
    let prevKey = ""
    for (const raw of rawItems) {
        const cleaned = decodeHtmlEntities(raw.replace(/<[^>]+>/g, " "))
            .replace(CAPTION_JUNK_RE, "")
            .replace(/[♪♫]/g, "")
            .replace(LEADING_TS_RE, "")
            .replace(/\s+/g, " ")
            .trim()
        if (!cleaned) continue
        const key = normLine(cleaned)
        if (!key || key === prevKey) continue
        prevKey = key
        lines.push(cleaned)
    }
    if (!lines.length) return ""
    // Group every 4 lines into a stanza so repeat detection can work cleanly
    const stanzas: string[] = []
    for (let i = 0; i < lines.length; i += 4) stanzas.push(lines.slice(i, i + 4).join("\n"))
    return stanzas.join("\n\n")
}

/** Official Gemini REST generateContent request payload using YouTube URL file_data. */
export function buildGeminiYouTubeRequest(videoId: string, model = GOOGLE_DEFAULT_MODEL) {
    const videoUrl = `https://www.youtube.com/watch?v=${videoId}`
    return {
        url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        body: {
            contents: [
                {
                    role: "user",
                    parts: [
                        {
                            text: "Transcribe ONLY the sung lyrics you clearly hear in this YouTube video. Never invent, guess, or complete missing lyrics. Separate stanzas with a blank line and label sections with [Verse], [Chorus], or [Bridge] when clear. If the video has no clear sung lyrics or cannot be heard, reply ONLY with: NO_LYRICS"
                        },
                        {
                            file_data: {
                                mime_type: "video/mp4",
                                file_uri: videoUrl
                            }
                        }
                    ]
                }
            ],
            generationConfig: {
                temperature: 0,
                maxOutputTokens: 2048
            }
        }
    }
}

export async function extractYouTubeLyrics(urlOrId: string): Promise<YtExtractResult> {
    const videoId = extractYouTubeVideoId(urlOrId)
    if (!videoId) return { ok: false, error: "Paste a valid YouTube video link (e.g. https://www.youtube.com/watch?v=...)." }

    let title = ""
    let channel = ""
    let captionLyrics = ""
    let botBlocked = false

    // 1. Try YouTube captions first (no API key needed)
    try {
        const { data: html } = await fetchRequest<string>(`https://www.youtube.com/watch?v=${videoId}&hl=en`, {
            method: "GET",
            headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" },
            timeout: 12000
        })
        const info = parseWatchPagePlayerResponse(typeof html === "string" ? html : "")
        if (info) {
            title = info.title
            channel = info.channel
            const isWebBotChallenge = info.status === "LOGIN_REQUIRED" && /not a bot/i.test(info.reason)
            if (isWebBotChallenge) {
                botBlocked = true
            } else if (info.status && info.status !== "OK") {
                const why = info.reason || info.status
                return { ok: false, videoId, title, channel, error: `Video is unavailable (${why}). Private or blocked videos cannot be read.` }
            } else {
                // Prefer manual captions over auto-generated (kind === "asr")
                const sorted = [...info.captionTracks].sort((a, b) => Number(a.kind === "asr") - Number(b.kind === "asr"))
                const chosen = sorted.find((t) => /^(en|tl|fil)/i.test(t.languageCode)) || sorted[0]
                if (chosen?.baseUrl) {
                    const capRes = await fetchRequest<string>(chosen.baseUrl, { method: "GET", headers: { "User-Agent": UA }, timeout: 10000 })
                    captionLyrics = parseCaptionXml(typeof capRes.data === "string" ? capRes.data : "")
                }
            }
        }
    } catch {
        // Watch page failed; continue to Gemini fallback if user has a key
    }

    if (captionLyrics.length >= 60) {
        return { ok: true, videoId, title, channel, lyrics: captionLyrics, source: "captions" }
    }

    // 2. Fallback: Gemini official YouTube URL file_data with the user's saved Google AI Studio key
    const apiKey = getAiKey("google")
    if (!apiKey) {
        return {
            ok: false,
            videoId,
            title,
            channel,
            error: botBlocked
                ? "YouTube blocked automatic caption reading on this network. Connect a free Google AI Studio key in Connect AI to transcribe from YouTube, or paste the lyrics directly."
                : "No usable YouTube captions found. Connect a free Google AI Studio key in Connect AI to transcribe lyrics from YouTube, or paste lyrics manually."
        }
    }

    try {
        const req = buildGeminiYouTubeRequest(videoId)
        const { data } = await fetchRequest(req.url, {
            method: "POST",
            body: req.body,
            headers: { "x-goog-api-key": apiKey, "content-type": "application/json" },
            timeout: 30000
        })
        const parts = data?.candidates?.[0]?.content?.parts
        const text = Array.isArray(parts) ? parts.map((p: any) => p?.text || "").join("").trim() : ""
        if (!text || /^NO_LYRICS$/i.test(text)) {
            return { ok: false, videoId, title, channel, error: "Could not hear clear lyrics in this video. Try another video or paste lyrics manually." }
        }
        return { ok: true, videoId, title, channel, lyrics: text, source: "gemini" }
    } catch (err: any) {
        const status = err?.response?.status
        const raw = String(err?.response?.data?.error?.message || err?.message || "")
        if (status === 401 || status === 403 || /api key|permission|unauthorized/i.test(raw)) {
            return { ok: false, videoId, title, channel, error: "Google AI Studio rejected the API key. Check it in Connect AI, or paste the lyrics directly." }
        }
        if (status === 429 || /\bquota\b|\brate[\s_-]?limit|\btoo many requests\b|\bresource_exhausted\b/i.test(raw)) {
            return { ok: false, videoId, title, channel, error: "Google AI Studio quota was reached. Try again later, or paste the lyrics directly." }
        }
        if (/timeout|aborted|enotfound|econnrefused|fetch failed|network/i.test(raw)) {
            return { ok: false, videoId, title, channel, error: "Could not reach Google AI Studio. Check your connection, or paste the lyrics directly." }
        }
        return { ok: false, videoId, title, channel, error: "Could not transcribe lyrics from this YouTube video. Try another video, or paste the lyrics directly." }
    }
}
