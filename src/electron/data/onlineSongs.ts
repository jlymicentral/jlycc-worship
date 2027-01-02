import type { OnlineSongEntry, OnlineSongPreview, OnlineSongPreviewSlide } from "../../types/OnlineSong"
import { DownloadError, driveDownloadUrl, fetchFromGoogle, isGoogleHost } from "./defaultBackgrounds"

const STALL_MS = 20000
export const MAX_FOLDER_HTML_BYTES = 10 * 1024 * 1024 // 10 MB
export const MAX_SHOW_BYTES = 2 * 1024 * 1024 // 2 MB

const DRIVE_ID_RE = /^[a-zA-Z0-9_-]{10,120}$/
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"])

export function extractDriveFolderId(input: string): string | null {
    const trimmed = String(input || "").trim()
    if (!trimmed) return null
    if (DRIVE_ID_RE.test(trimmed)) return trimmed

    let url: URL
    try {
        url = new URL(trimmed)
    } catch {
        return null
    }
    if (!isGoogleHost(url)) return null

    const folderMatch = url.pathname.match(/\/folders\/([a-zA-Z0-9_-]{10,120})(?:[/?#]|$)/)
    if (folderMatch) return folderMatch[1]

    const queryId = url.searchParams.get("id")
    if (queryId && DRIVE_ID_RE.test(queryId)) return queryId

    return null
}

function decodeHtmlEntities(text: string): string {
    return text
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&#(\d+);/g, (_, dec) => {
            const code = Number(dec)
            return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ""
        })
        .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
            const code = parseInt(hex, 16)
            return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ""
        })
}

export function sanitizeSongFileName(raw: string): string {
    if (typeof raw !== "string") return ""
    let name = raw.replace(/\0/g, "").trim()
    // Strip path traversal and any directory prefixes
    name = name.replace(/\\/g, "/")
    if (name.includes("/"))
        name =
            name
                .split("/")
                .filter((part) => part && part !== "." && part !== "..")
                .pop() || ""
    name = name.replace(/\.show$/i, "")
    name = name.replace(/\.\.+/g, " ")
    name = name.replace(/[:/\\?%*|│"<>╠┤╡╝╖┐¬\x00-\x1F\x7F]/g, " ")
    name = name
        .replace(/\s+/g, " ")
        .trim()
        .replace(/[.\s]+$/g, "")
    if (!name) return ""
    if (WINDOWS_RESERVED.test(name)) name += "_"
    if (name.length > 200) name = name.slice(0, 200).replace(/[.\s]+$/g, "")
    return name
}

// every file of a public folder page: Drive id and decoded file name
function parseFolderFiles(html: string): { id: string; title: string }[] {
    if (typeof html !== "string" || !html) return []

    const files: { id: string; title: string }[] = []
    const seen = new Set<string>()
    const parts = html.split(/<div\s+class="flip-entry"/i)

    for (let i = 1; i < parts.length; i++) {
        const block = parts[i]
        const idMatch = block.match(/\/file\/d\/([a-zA-Z0-9_-]{10,120})(?:[/"'?#]|$)/) || block.match(/\bid="entry-([a-zA-Z0-9_-]{10,120})"/)
        const titleMatch = block.match(/class="flip-entry-title"[^>]*>([\s\S]*?)<\/div>/i)
        if (!idMatch || !titleMatch || seen.has(idMatch[1])) continue

        seen.add(idMatch[1])
        files.push({ id: idMatch[1], title: decodeHtmlEntities(titleMatch[1].replace(/<[^>]*>/g, "")).trim() })
    }

    return files
}

export function parseDriveFolderHtml(html: string): OnlineSongEntry[] {
    const entries: OnlineSongEntry[] = []
    for (const { id, title } of parseFolderFiles(html)) {
        if (!/\.show$/i.test(title)) continue
        const cleanName = sanitizeSongFileName(title)
        if (cleanName) entries.push({ id, name: cleanName, fileName: `${cleanName}.show` })
    }
    return entries.sort((a, b) => a.name.localeCompare(b.name))
}

export const CATALOG_FILE = "catalog.json"
export const MAX_CATALOG_BYTES = 5 * 1024 * 1024 // 5 MB
const MAX_CATALOG_ROWS = 50000

type CatalogRow = { author: string; chords?: boolean }

/** catalog.json is untrusted: a bad file gives null, a bad row is skipped. chords stay unknown unless true/false. */
export function parseSongCatalog(raw: string): Map<string, CatalogRow> | null {
    if (typeof raw !== "string" || Buffer.byteLength(raw, "utf8") > MAX_CATALOG_BYTES) return null
    let parsed: unknown
    try {
        parsed = safeJsonParse(raw)
    } catch {
        return null
    }
    if (!Array.isArray(parsed) || parsed.length > MAX_CATALOG_ROWS) return null

    const rows = new Map<string, CatalogRow>()
    for (const row of parsed) {
        if (!isPlainObject(row) || typeof row.id !== "string" || !DRIVE_ID_RE.test(row.id) || typeof row.title !== "string") continue
        const author =
            typeof row.author === "string"
                ? row.author
                      .replace(/[\x00-\x1F\x7F]/g, " ")
                      .trim()
                      .slice(0, 200)
                : ""
        rows.set(row.id, typeof row.chords === "boolean" ? { author, chords: row.chords } : { author })
    }
    return rows
}

/** The folder list is the truth: a catalog row for a file no longer there is ignored, a new file has no row (stale catalog). */
export function applySongCatalog(songs: OnlineSongEntry[], catalog: Map<string, CatalogRow> | null): OnlineSongEntry[] {
    if (!catalog) return songs
    return songs.map((song) => {
        const row = catalog.get(song.id)
        return row ? { ...song, ...row } : song
    })
}

// the renderer waits 30 s for the whole list (onlineFolder.ts): folder + catalog must answer before that
export const LIST_DEADLINE_MS = 25000

async function fetchSongCatalog(html: string, timeoutMs: number): Promise<Map<string, CatalogRow> | null> {
    const file = parseFolderFiles(html).find((a) => a.title.toLowerCase() === CATALOG_FILE)
    if (!file || timeoutMs <= 0) return null
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
        const res = await fetchFromGoogle(driveDownloadUrl(file.id), controller.signal)
        if (!res.ok || res.headers.get("content-type")?.includes("text/html")) return null
        return parseSongCatalog(await readTextWithCap(res, MAX_CATALOG_BYTES, controller))
    } catch {
        // no catalog: listed as before, chords unknown
        controller.abort()
        return null
    } finally {
        clearTimeout(timer)
    }
}

function isPlainObject(val: unknown): val is Record<string, any> {
    return !!val && typeof val === "object" && !Array.isArray(val)
}

function safeJsonParse(raw: string): unknown {
    return JSON.parse(raw, (key, value) => {
        if (FORBIDDEN_KEYS.has(key)) return undefined
        return value
    })
}

function safeString(val: unknown, maxLen = 10000): string {
    return typeof val === "string" ? val.slice(0, maxLen) : ""
}

const ALLOWED_CSS_FUNCTIONS = new Set(["rgb", "rgba", "hsl", "hsla", "calc", "linear-gradient", "radial-gradient", "translate", "translatex", "translatey", "scale", "rotate"])
const CSS_PROP_RE = /^[a-zA-Z-]{1,50}$/
const DISALLOWED_CSS_PROPS = new Set(["behavior", "-moz-binding"])
const CSS_URI_RE = /(?:[a-z][a-z0-9+.-]*:\/\/|(?:data|file|javascript|vbscript|blob)\s*:)/i
const CSS_FUNC_RE = /([a-zA-Z_-][a-zA-Z0-9_-]*)\s*\(/g
const SAFE_COLOR_RE = /^(?:#[0-9a-fA-F]{3,8}|(?:rgb|rgba|hsl|hsla)\(\s*[\d.,%\s/]+\s*\)|[a-zA-Z]{3,20})$/

function isSafeCssDeclaration(decl: string): boolean {
    if (!decl || decl.includes("\\") || decl.includes("@") || CSS_URI_RE.test(decl)) return false
    const colon = decl.indexOf(":")
    if (colon <= 0) return false
    const prop = decl.slice(0, colon).trim().toLowerCase()
    const value = decl.slice(colon + 1).trim()
    if (!value || !CSS_PROP_RE.test(prop) || DISALLOWED_CSS_PROPS.has(prop)) return false

    CSS_FUNC_RE.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = CSS_FUNC_RE.exec(value)) !== null) {
        if (!ALLOWED_CSS_FUNCTIONS.has(match[1].toLowerCase())) return false
    }
    return true
}

export function sanitizeCssStyle(val: unknown, maxLen = 1000): string {
    if (typeof val !== "string" || !val.trim()) return ""
    // Strip complete comments and anything after an unclosed comment
    const noComments = val
        .slice(0, maxLen)
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\*[\s\S]*$/, "")
    const safeDecls = noComments
        .split(";")
        .map((part) => part.trim())
        .filter(isSafeCssDeclaration)
    return safeDecls.length ? `${safeDecls.join(";")};` : ""
}

export function sanitizeSlideColor(val: unknown): string | null {
    if (typeof val !== "string") return null
    const trimmed = val.trim().slice(0, 40)
    return SAFE_COLOR_RE.test(trimmed) ? trimmed : null
}

const CHORD_ID_RE = /^[a-zA-Z0-9_-]{1,40}$/
// a chord name: letters, digits, accidentals and slash/bracket marks only, no markup
const CHORD_KEY_RE = /^[A-Za-z0-9#♯♭°ø+\-/().,' ]{1,16}$/
const MAX_LINE_CHORDS = 64
// only the app's own song theme may come from a download; anything else falls back to none
const ALLOWED_TEMPLATES = new Set(["mwSong"])

/** Line chords of a downloaded song: strict {id,pos,key}, inside the line text, at most 64 a line. Not shown on output unless the user turns chords on. */
export function sanitizeLineChords(chords: unknown, textLength: number): { id: string; pos: number; key: string }[] {
    if (!Array.isArray(chords)) return []
    const clean: { id: string; pos: number; key: string }[] = []
    const ids = new Set<string>()
    for (const chord of chords.slice(0, MAX_LINE_CHORDS * 2)) {
        if (!isPlainObject(chord) || typeof chord.id !== "string" || typeof chord.key !== "string" || !Number.isInteger(chord.pos)) continue
        const key = chord.key.trim()
        if (!CHORD_ID_RE.test(chord.id) || ids.has(chord.id) || !CHORD_KEY_RE.test(key) || chord.pos < 0 || chord.pos > textLength) continue
        ids.add(chord.id)
        clean.push({ id: chord.id, pos: chord.pos, key })
        if (clean.length >= MAX_LINE_CHORDS) break
    }
    return clean
}

function sanitizeSlideItems(items: unknown): any[] {
    if (!Array.isArray(items)) return []
    const clean: any[] = []
    for (const item of items) {
        if (!isPlainObject(item)) continue
        // Only keep text items; drop media, image, video, web, icon, timer, action, etc.
        if (item.type && item.type !== "text") continue
        if (!Array.isArray(item.lines)) continue

        const lines: any[] = []
        for (const line of item.lines) {
            if (!isPlainObject(line) || !Array.isArray(line.text)) continue
            const textParts: any[] = []
            for (const part of line.text) {
                if (!isPlainObject(part)) continue
                const value = safeString(part.value, 4000)
                textParts.push({ value, style: sanitizeCssStyle(part.style, 1000) })
            }
            if (!textParts.length) continue
            const chords = sanitizeLineChords(
                line.chords,
                textParts.reduce((n, part) => n + part.value.length, 0)
            )
            lines.push(chords.length ? { align: sanitizeCssStyle(line.align, 500), text: textParts, chords } : { align: sanitizeCssStyle(line.align, 500), text: textParts })
        }

        clean.push({
            type: "text",
            style: sanitizeCssStyle(item.style, 1000),
            align: sanitizeCssStyle(item.align, 500),
            lines
        })
    }
    return clean
}

// chord names placed over their letter, for the preview (monospace)
function chordLine(chords: { pos: number; key: string }[]): string {
    let out = ""
    for (const { pos, key } of [...chords].sort((a, b) => a.pos - b.pos)) out += " ".repeat(Math.max(out ? 1 : 0, pos - out.length)) + key
    return out
}

function extractSlideLines(items: any[]): { lines: string[]; chords: string[] } {
    const out = { lines: [] as string[], chords: [] as string[] }
    for (const item of items) {
        if (!Array.isArray(item.lines)) continue
        for (const line of item.lines) {
            const raw = (line.text || []).map((part: any) => (typeof part?.value === "string" ? part.value : "")).join("")
            const text = raw.trimEnd()
            const lead = text.length - text.trimStart().length
            if (!text.trim()) continue
            out.lines.push(text.trim())
            out.chords.push(line.chords?.length ? chordLine(line.chords.map((c: any) => ({ pos: Math.max(0, c.pos - lead), key: c.key }))) : "")
        }
    }
    return out
}

export function validateAndSanitizeShow(rawText: string, fallbackName = ""): { ok: true; id: string; show: Record<string, any>; preview: OnlineSongPreview } | { ok: false; error: string } {
    if (typeof rawText !== "string" || !rawText.trim()) return { ok: false, error: "Empty song file." }
    if (Buffer.byteLength(rawText, "utf8") > MAX_SHOW_BYTES) return { ok: false, error: "Song file is too large." }

    let parsed: unknown
    try {
        parsed = safeJsonParse(rawText)
    } catch {
        return { ok: false, error: "Song file is not valid JSON." }
    }

    let rawId = ""
    let rawShow: unknown = parsed
    if (Array.isArray(parsed)) {
        if (parsed.length < 2 || typeof parsed[0] !== "string") return { ok: false, error: "Invalid .show file structure." }
        rawId = parsed[0]
        rawShow = parsed[1]
    }

    if (!isPlainObject(rawShow) || !isPlainObject(rawShow.slides)) {
        return { ok: false, error: "Invalid .show file: missing slides." }
    }

    const name = sanitizeSongFileName(safeString(rawShow.name, 300) || fallbackName) || "Untitled"
    const id = /^[a-zA-Z0-9_-]{3,80}$/.test(rawId) ? rawId : `online_${Date.now().toString(36)}`

    // Sanitize slides: keep text only, strip actions/media/file paths
    const cleanSlides: Record<string, any> = {}
    const slideEntries = Object.entries(rawShow.slides)
    if (slideEntries.length > 500) return { ok: false, error: "Song file has too many slides." }

    for (const [slideId, rawSlide] of slideEntries) {
        if (FORBIDDEN_KEYS.has(slideId) || !isPlainObject(rawSlide)) continue
        const items = sanitizeSlideItems(rawSlide.items)
        const slide: Record<string, any> = {
            group: rawSlide.group === null ? null : safeString(rawSlide.group, 120),
            color: rawSlide.color === null ? null : sanitizeSlideColor(rawSlide.color),
            settings: {},
            notes: safeString(rawSlide.notes, 2000),
            items
        }
        if (typeof rawSlide.globalGroup === "string") slide.globalGroup = safeString(rawSlide.globalGroup, 60)
        if (Array.isArray(rawSlide.children)) {
            slide.children = rawSlide.children.filter((c: unknown) => typeof c === "string" && !FORBIDDEN_KEYS.has(c)).slice(0, 100)
        }
        cleanSlides[slideId] = slide
    }

    if (!Object.keys(cleanSlides).length) return { ok: false, error: "Song file has no valid slides." }

    // Sanitize layouts: keep slide order only, drop actions/background/audio/overlays/mics/timers
    const cleanLayouts: Record<string, any> = {}
    if (isPlainObject(rawShow.layouts)) {
        for (const [layoutId, rawLayout] of Object.entries(rawShow.layouts)) {
            if (FORBIDDEN_KEYS.has(layoutId) || !isPlainObject(rawLayout)) continue
            const slides = Array.isArray(rawLayout.slides)
                ? rawLayout.slides
                      .filter((s: unknown) => isPlainObject(s) && typeof s.id === "string" && !!cleanSlides[s.id])
                      .slice(0, 500)
                      .map((s: any) => (s.disabled ? { id: s.id, disabled: true } : { id: s.id }))
                : []
            cleanLayouts[layoutId] = {
                name: safeString(rawLayout.name, 120) || "Default",
                notes: safeString(rawLayout.notes, 1000),
                slides
            }
        }
    }

    if (!Object.keys(cleanLayouts).length) {
        cleanLayouts.default = {
            name: "Default",
            notes: "",
            slides: Object.keys(cleanSlides).map((slideId) => ({ id: slideId }))
        }
    }

    const activeLayout = isPlainObject(rawShow.settings) && typeof rawShow.settings.activeLayout === "string" && cleanLayouts[rawShow.settings.activeLayout] ? rawShow.settings.activeLayout : Object.keys(cleanLayouts)[0]

    const rawMeta = isPlainObject(rawShow.meta) ? rawShow.meta : {}
    const meta: Record<string, string> = {}
    for (const key of ["title", "author", "artist", "copyright", "CCLI", "key", "number", "publisher"]) {
        const val = safeString(rawMeta[key], 300).trim()
        if (val) meta[key] = val
    }
    if (!meta.title) meta.title = name

    const rawTemplate = isPlainObject(rawShow.settings) ? rawShow.settings.template : null
    const template = typeof rawTemplate === "string" && ALLOWED_TEMPLATES.has(rawTemplate) ? rawTemplate : null

    const now = Date.now()
    const cleanShow = {
        name,
        private: false,
        category: "song",
        settings: { activeLayout, template },
        timestamps: { created: now, modified: now, used: null },
        quickAccess: {},
        meta,
        slides: cleanSlides,
        layouts: cleanLayouts,
        media: {}
    }

    // Build lyrics preview in layout order (including child slides)
    const previewSlides: OnlineSongPreviewSlide[] = []
    const layoutSlides = cleanLayouts[activeLayout]?.slides || []
    const visited = new Set<string>()
    const pushSlide = (slideId: string, fallbackGroup = "") => {
        const s = cleanSlides[slideId]
        if (!s) return
        const { lines, chords } = extractSlideLines(s.items)
        if (lines.length) previewSlides.push(chords.some(Boolean) ? { group: s.group || fallbackGroup || "", lines, chords } : { group: s.group || fallbackGroup || "", lines })
        if (Array.isArray(s.children)) {
            for (const childId of s.children) {
                if (cleanSlides[childId]) pushSlide(childId, s.group || fallbackGroup)
            }
        }
    }
    for (const ref of layoutSlides) {
        if (ref.disabled) continue
        visited.add(ref.id)
        pushSlide(ref.id)
    }
    if (!previewSlides.length) {
        for (const slideId of Object.keys(cleanSlides)) {
            if (!visited.has(slideId)) pushSlide(slideId)
        }
    }

    return {
        ok: true,
        id,
        show: cleanShow,
        preview: {
            title: meta.title || name,
            author: meta.author || meta.artist || "",
            copyright: meta.copyright || "",
            slides: previewSlides
        }
    }
}

async function readTextWithCap(res: Response, maxBytes: number, controller: AbortController): Promise<string> {
    if (!res.body) return ""
    const chunks: Buffer[] = []
    let total = 0
    let stall = setTimeout(() => controller.abort(), STALL_MS)
    try {
        for await (const chunk of res.body as any as AsyncIterable<Uint8Array>) {
            clearTimeout(stall)
            stall = setTimeout(() => controller.abort(), STALL_MS)
            total += chunk.length
            if (total > maxBytes) throw new DownloadError("File exceeds the allowed size limit.")
            chunks.push(Buffer.from(chunk))
        }
    } finally {
        clearTimeout(stall)
    }
    return Buffer.concat(chunks).toString("utf8")
}

export async function listOnlineSongs(folderInput: string): Promise<{ folderId?: string; songs?: OnlineSongEntry[]; error?: string }> {
    const folderId = extractDriveFolderId(folderInput)
    if (!folderId) return { error: "Please enter a valid public Google Drive folder link." }

    const deadline = Date.now() + LIST_DEADLINE_MS
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), STALL_MS)
    try {
        const url = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}`
        const res = await fetchFromGoogle(url, controller.signal)
        if (!res.ok) return { error: `Google Drive returned status ${res.status}. Make sure the folder is public.` }
        const html = await readTextWithCap(res, MAX_FOLDER_HTML_BYTES, controller)
        const songs = parseDriveFolderHtml(html)
        if (!songs.length) return { folderId, songs: [], error: "No .show song files found in that folder. Make sure the folder is shared publicly." }
        // the catalog is optional: it only gets the time left, a slow one never drops the folder list
        return { folderId, songs: applySongCatalog(songs, await fetchSongCatalog(html, Math.min(STALL_MS, deadline - Date.now()))) }
    } catch (err: any) {
        controller.abort()
        if (err instanceof DownloadError) return { error: err.message }
        return { error: "Could not reach Google Drive. Check the internet connection and folder link." }
    } finally {
        clearTimeout(timer)
    }
}

export async function fetchOnlineSong(fileId: string, fallbackName = ""): Promise<{ id?: string; show?: Record<string, any>; preview?: OnlineSongPreview; error?: string }> {
    const cleanId = String(fileId || "").trim()
    if (!DRIVE_ID_RE.test(cleanId)) return { error: "Invalid Google Drive file ID." }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), STALL_MS)
    try {
        const res = await fetchFromGoogle(driveDownloadUrl(cleanId), controller.signal)
        if (!res.ok) return { error: `Google Drive did not send the song (${res.status}).` }
        if (res.headers.get("content-type")?.includes("text/html")) {
            return { error: "Google Drive is not giving out this file right now. Please retry later." }
        }
        const text = await readTextWithCap(res, MAX_SHOW_BYTES, controller)
        const validated = validateAndSanitizeShow(text, fallbackName)
        if (!validated.ok) return { error: validated.error }
        return { id: validated.id, show: validated.show, preview: validated.preview }
    } catch (err: any) {
        controller.abort()
        if (err instanceof DownloadError) return { error: err.message }
        return { error: "Could not download the song from Google Drive. Check your internet connection." }
    } finally {
        clearTimeout(timer)
    }
}
