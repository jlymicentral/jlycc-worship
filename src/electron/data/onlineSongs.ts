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
    if (name.includes("/")) name = name.split("/").filter((part) => part && part !== "." && part !== "..").pop() || ""
    name = name.replace(/\.show$/i, "")
    name = name.replace(/\.\.+/g, " ")
    name = name.replace(/[:/\\?%*|│"<>╠┤╡╝╖┐¬\x00-\x1F\x7F]/g, " ")
    name = name.replace(/\s+/g, " ").trim().replace(/[.\s]+$/g, "")
    if (!name) return ""
    if (WINDOWS_RESERVED.test(name)) name += "_"
    if (name.length > 200) name = name.slice(0, 200).replace(/[.\s]+$/g, "")
    return name
}

export function parseDriveFolderHtml(html: string): OnlineSongEntry[] {
    if (typeof html !== "string" || !html) return []

    const entries: OnlineSongEntry[] = []
    const seen = new Set<string>()
    const parts = html.split(/<div\s+class="flip-entry"/i)

    for (let i = 1; i < parts.length; i++) {
        const block = parts[i]
        const idMatch = block.match(/\/file\/d\/([a-zA-Z0-9_-]{10,120})(?:[/"'?#]|$)/) || block.match(/\bid="entry-([a-zA-Z0-9_-]{10,120})"/)
        const titleMatch = block.match(/class="flip-entry-title"[^>]*>([\s\S]*?)<\/div>/i)
        if (!idMatch || !titleMatch) continue

        const id = idMatch[1]
        if (seen.has(id)) continue

        const rawTitle = decodeHtmlEntities(titleMatch[1].replace(/<[^>]*>/g, "")).trim()
        if (!/\.show$/i.test(rawTitle)) continue

        const cleanName = sanitizeSongFileName(rawTitle)
        if (!cleanName) continue

        seen.add(id)
        entries.push({ id, name: cleanName, fileName: `${cleanName}.show` })
    }

    return entries.sort((a, b) => a.name.localeCompare(b.name))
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

const ALLOWED_CSS_FUNCTIONS = new Set([
    "rgb",
    "rgba",
    "hsl",
    "hsla",
    "calc",
    "linear-gradient",
    "radial-gradient",
    "translate",
    "translatex",
    "translatey",
    "scale",
    "rotate"
])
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
            if (textParts.length) lines.push({ align: sanitizeCssStyle(line.align, 500), text: textParts })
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

function extractSlideLines(items: any[]): string[] {
    const out: string[] = []
    for (const item of items) {
        if (!Array.isArray(item.lines)) continue
        for (const line of item.lines) {
            const text = (line.text || [])
                .map((part: any) => (typeof part?.value === "string" ? part.value : ""))
                .join("")
                .trim()
            if (text) out.push(text)
        }
    }
    return out
}

export function validateAndSanitizeShow(
    rawText: string,
    fallbackName = ""
): { ok: true; id: string; show: Record<string, any>; preview: OnlineSongPreview } | { ok: false; error: string } {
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

    const activeLayout =
        isPlainObject(rawShow.settings) && typeof rawShow.settings.activeLayout === "string" && cleanLayouts[rawShow.settings.activeLayout]
            ? rawShow.settings.activeLayout
            : Object.keys(cleanLayouts)[0]

    const rawMeta = isPlainObject(rawShow.meta) ? rawShow.meta : {}
    const meta: Record<string, string> = {}
    for (const key of ["title", "author", "artist", "copyright", "CCLI", "key", "number", "publisher"]) {
        const val = safeString(rawMeta[key], 300).trim()
        if (val) meta[key] = val
    }
    if (!meta.title) meta.title = name

    const now = Date.now()
    const cleanShow = {
        name,
        private: false,
        category: "song",
        settings: { activeLayout, template: null },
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
        const lines = extractSlideLines(s.items)
        if (lines.length) previewSlides.push({ group: s.group || fallbackGroup || "", lines })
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

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), STALL_MS)
    try {
        const url = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}`
        const res = await fetchFromGoogle(url, controller.signal)
        if (!res.ok) return { error: `Google Drive returned status ${res.status}. Make sure the folder is public.` }
        const html = await readTextWithCap(res, MAX_FOLDER_HTML_BYTES, controller)
        const songs = parseDriveFolderHtml(html)
        if (!songs.length) return { folderId, songs: [], error: "No .show song files found in that folder. Make sure the folder is shared publicly." }
        return { folderId, songs }
    } catch (err: any) {
        controller.abort()
        if (err instanceof DownloadError) return { error: err.message }
        return { error: "Could not reach Google Drive. Check the internet connection and folder link." }
    } finally {
        clearTimeout(timer)
    }
}

export async function fetchOnlineSong(
    fileId: string,
    fallbackName = ""
): Promise<{ id?: string; show?: Record<string, any>; preview?: OnlineSongPreview; error?: string }> {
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
