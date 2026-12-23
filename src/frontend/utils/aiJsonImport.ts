export const MAX_AI_IMPORT_BYTES = 2 * 1024 * 1024 // 2 MB

export interface ImportedSong {
    title: string
    author: string
    copyright: string
    slides: string[]
}

export interface AiImportResult {
    ok: boolean
    songs?: ImportedSong[]
    error?: string
}

function normalizeSong(raw: any): ImportedSong | null {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
    const title = String(raw.title || raw.name || "").trim()
    if (!title) return null

    let slides: string[] = []
    if (Array.isArray(raw.slides)) {
        slides = raw.slides
            .map((s: any) => (typeof s === "string" ? s.trim() : String(s?.text || "").trim()))
            .filter(Boolean)
    } else if (typeof raw.lyrics === "string" && raw.lyrics.trim()) {
        slides = raw.lyrics
            .split(/\n{2,}/)
            .map((block: string) => block.trim())
            .filter(Boolean)
    }

    if (!slides.length) return null
    return {
        title: title.slice(0, 200),
        author: String(raw.author || "").trim().slice(0, 200),
        copyright: String(raw.copyright || "").trim().slice(0, 300),
        slides
    }
}

/**
 * Validate and parse a local song-import JSON file for My AI.
 * Strictly offline: never performs network or cloud calls.
 */
export function parseAiSongImportJson(input: string): AiImportResult {
    if (typeof input !== "string" || !input.trim()) {
        return { ok: false, error: "JSON file is empty." }
    }
    const bytes = new TextEncoder().encode(input).byteLength
    if (bytes > MAX_AI_IMPORT_BYTES) {
        return { ok: false, error: "JSON file exceeds 2 MB limit." }
    }

    let parsed: any
    try {
        parsed = JSON.parse(input)
    } catch {
        return { ok: false, error: "Invalid JSON syntax." }
    }

    const rawList = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.songs) ? parsed.songs : [parsed]
    const songs: ImportedSong[] = []
    for (const item of rawList) {
        const song = normalizeSong(item)
        if (song) songs.push(song)
    }

    if (!songs.length) {
        return { ok: false, error: "No valid songs found. Expected { title, slides: [...] } or { songs: [...] }." }
    }
    return { ok: true, songs }
}

/**
 * Format an ImportedSong into plain-text sections compatible with `convertText`
 * so songs can be saved directly into the Shows store (category: "song").
 */
export function formatImportedSongText(song: ImportedSong): string {
    const meta: string[] = []
    if (song.author) meta.push(`Author=${song.author}`)
    if (song.copyright) meta.push(`Copyright=${song.copyright}`)
    const body = song.slides.join("\n\n")
    return meta.length ? `${meta.join("\n")}\n\n${body}` : body
}
