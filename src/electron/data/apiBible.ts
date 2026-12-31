import crypto from "crypto"
import { API_BIBLE_VERSIONS, getApiBibleVersion, type ApiBibleAvailableVersion, type ApiBibleVersionDef } from "../../types/ApiBible"

export const API_BIBLE_BASE = "https://rest.api.bible/v1"
export const FUMS_ENDPOINT = "https://fums.api.bible/f3"

// Section 11 requires <= 30 days; docs recommend <= 14 days. In-memory LRU only (no disk/bulk persistence).
export const CACHE_TTL_MS = 14 * 24 * 60 * 60 * 1000
export const MAX_CACHED_CHAPTERS = 20
export const REQUEST_TIMEOUT_MS = 10_000

// 1-indexed canonical USFM book codes matching defaultBibleBookNames
export const USFM_BOOKS = [
    "",
    "GEN", "EXO", "LEV", "NUM", "DEU", "JOS", "JDG", "RUT", "1SA", "2SA",
    "1KI", "2KI", "1CH", "2CH", "EZR", "NEH", "EST", "JOB", "PSA", "PRO",
    "ECC", "SNG", "ISA", "JER", "LAM", "EZK", "DAN", "HOS", "JOL", "AMO",
    "OBA", "JON", "MIC", "NAM", "HAB", "ZEP", "HAG", "ZEC", "MAL",
    "MAT", "MRK", "LUK", "JHN", "ACT", "ROM", "1CO", "2CO", "GAL", "EPH",
    "PHP", "COL", "1TH", "2TH", "1TI", "2TI", "TIT", "PHM", "HEB", "JAS",
    "1PE", "2PE", "1JN", "2JN", "3JN", "JUD", "REV"
]

export type ApiBibleErrorCode = "no_key" | "invalid_key" | "no_access" | "quota" | "offline" | "not_found" | "bad_response"

export interface ApiBibleVerse {
    number: number
    text: string
}

export interface ApiBibleTestResult {
    ok: boolean
    bibleName?: string
    abbreviation?: string
    copyright?: string
    available?: ApiBibleAvailableVersion[]
    code?: ApiBibleErrorCode
    error?: string
}

export interface ApiBibleChapterResult {
    ok: boolean
    bibleId?: string
    bookNumber?: number
    chapterNumber?: number
    reference?: string
    abbreviation?: string
    copyright?: string
    verses?: ApiBibleVerse[]
    cached?: boolean
    code?: ApiBibleErrorCode
    error?: string
}

interface ResolvedBibles {
    keyHash: string
    versions: Map<string, ApiBibleAvailableVersion>
    fetchedAt: number
}

interface CachedChapter {
    keyHash: string
    bibleId: string
    bookNumber: number
    chapterNumber: number
    reference: string
    abbreviation: string
    copyright: string
    verses: ApiBibleVerse[]
    fumsToken?: string
    fetchedAt: number
}

interface FetchDeps {
    getKey?: () => string
    fetchImpl?: typeof fetch
    now?: () => number
    reportFums?: (token: string, fetchImpl: typeof fetch) => void
}

const deviceId = crypto.randomUUID()
const sessionId = crypto.randomUUID()
let resolvedBibles: ResolvedBibles | null = null
// Insertion order = LRU order (delete + re-insert on hit)
const chapterCache = new Map<string, CachedChapter>()

function hashKey(key: string): string {
    return crypto.createHash("sha256").update(key).digest("hex").slice(0, 16)
}

function cacheKey(keyHash: string, bibleId: string, bookNumber: number, chapterNumber: number): string {
    return `${keyHash}:${bibleId}:${bookNumber}:${chapterNumber}`
}

export function clearApiBibleCache(): void {
    resolvedBibles = null
    chapterCache.clear()
}

export function getApiBibleCacheSize(): number {
    return chapterCache.size
}

function mapHttpError(status: number, context: "key" | "chapter", versionLabel = "this Bible"): { code: ApiBibleErrorCode; error: string } {
    if (status === 401) return { code: "invalid_key", error: "API.Bible key is invalid. Check your key in Scripture > Import > Online Bibles." }
    if (status === 403) return { code: "no_access", error: `This API.Bible key does not have access to ${versionLabel}. Enable ${versionLabel} in your API.Bible dashboard.` }
    if (status === 429) return { code: "quota", error: "API.Bible rate limit or monthly quota reached. Try again later." }
    if (status === 404) {
        return context === "chapter"
            ? { code: "not_found", error: `Chapter not found in ${versionLabel}.` }
            : { code: "no_access", error: "API.Bible endpoint not found." }
    }
    return { code: "bad_response", error: `API.Bible returned an unexpected error (HTTP ${status}).` }
}

function isTimeoutOrNetworkError(err: unknown): boolean {
    if (!err) return true
    const name = (err as any).name || ""
    const msg = String((err as any).message || err).toLowerCase()
    return name === "AbortError" || name === "TypeError" || msg.includes("fetch") || msg.includes("network") || msg.includes("enotfound") || msg.includes("econn") || msg.includes("timeout")
}

async function fetchJson(url: string, apiKey: string, fetchImpl: typeof fetch): Promise<{ ok: true; body: any } | { ok: false; status?: number; offline?: boolean }> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    try {
        const res = await fetchImpl(url, {
            method: "GET",
            headers: { "api-key": apiKey, Accept: "application/json" },
            signal: controller.signal
        })
        if (!res.ok) return { ok: false, status: res.status }
        const body = await res.json()
        return { ok: true, body }
    } catch (err) {
        return { ok: false, offline: isTimeoutOrNetworkError(err) }
    } finally {
        clearTimeout(timer)
    }
}

export function defaultReportFums(fumsToken: string, fetchImpl: typeof fetch = fetch): void {
    if (!fumsToken) return
    const url = `${FUMS_ENDPOINT}?t=${encodeURIComponent(fumsToken)}&dId=${encodeURIComponent(deviceId)}&sId=${encodeURIComponent(sessionId)}`
    // Fire-and-forget; never block UI or log tokens
    Promise.resolve(fetchImpl(url, { method: "GET" })).catch(() => {})
}

function decodeEntities(text: string): string {
    return text
        .replace(/&nbsp;/gi, " ")
        .replace(/&amp;/gi, "&")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
        .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(parseInt(num, 10)))
}

// Strip angle brackets after entity decoding so untrusted API markup can never reach renderer {@html}.
function cleanVerseText(text: string): string {
    return decodeEntities(text).replace(/[<>]/g, "").replace(/\s+/g, " ").trim()
}

// Parse API.Bible content-type=json tree without altering Scripture wording.
export function parseApiBibleJsonContent(content: any): ApiBibleVerse[] {
    if (!Array.isArray(content)) return []
    const buckets = new Map<number, string[]>()
    let currentVerse = 0

    const pushText = (raw: string) => {
        if (!currentVerse || !raw) return
        const list = buckets.get(currentVerse) || []
        list.push(raw)
        buckets.set(currentVerse, list)
    }

    const walk = (node: any) => {
        if (!node) return
        if (typeof node === "string") {
            pushText(node)
            return
        }
        if (Array.isArray(node)) {
            node.forEach(walk)
            return
        }
        if (node.type === "text" && typeof node.text === "string") {
            pushText(node.text)
            return
        }
        if (node.name === "verse" && node.attrs) {
            const numMatch = String(node.attrs.number || node.attrs.sid || "").match(/(\d+)$/)
            if (numMatch) currentVerse = Number(numMatch[1])
            // Do not include the printed verse number badge in verse body text
            return
        }
        if (node.attrs?.style === "v" || (Array.isArray(node.attrs?.class) && node.attrs.class.includes("v"))) {
            const num = Number(String(node.attrs?.["data-number"] || "").match(/\d+/)?.[0])
            if (num) currentVerse = num
            return
        }
        if (Array.isArray(node.items)) {
            node.items.forEach(walk)
            if (node.name === "para") pushText(" ")
        }
    }

    walk(content)
    return Array.from(buckets.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([number, parts]) => ({ number, text: cleanVerseText(parts.join("")) }))
        .filter((v) => v.number > 0 && v.text.length > 0)
}

// Parse API.Bible HTML chapter output as fallback when JSON tree is unavailable.
export function parseApiBibleHtmlContent(html: string): ApiBibleVerse[] {
    if (typeof html !== "string" || !html.trim()) return []
    const buckets = new Map<number, string[]>()
    const markerRe = /<span[^>]*data-number="(\d+)"[^>]*class="[^"]*\bv\b[^"]*"[^>]*>[\s\S]*?<\/span>|<span[^>]*class="[^"]*\bv\b[^"]*"[^>]*data-number="(\d+)"[^>]*>[\s\S]*?<\/span>|<span[^>]*class="[^"]*\bv\b[^"]*"[^>]*>\s*(\d+)\s*<\/span>/gi

    const matches: { index: number; end: number; num: number }[] = []
    let m: RegExpExecArray | null
    while ((m = markerRe.exec(html)) !== null) {
        const num = Number(m[1] || m[2] || m[3])
        if (num > 0) matches.push({ index: m.index, end: m.index + m[0].length, num })
    }
    if (!matches.length) return []

    for (let i = 0; i < matches.length; i++) {
        const cur = matches[i]
        const nextIndex = i + 1 < matches.length ? matches[i + 1].index : html.length
        const slice = html.slice(cur.end, nextIndex)
        const text = cleanVerseText(slice.replace(/<[^>]+>/g, " "))
        if (!text) continue
        const list = buckets.get(cur.num) || []
        list.push(text)
        buckets.set(cur.num, list)
    }

    return Array.from(buckets.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([number, parts]) => ({ number, text: cleanVerseText(parts.join(" ")) }))
        .filter((v) => v.number > 0 && v.text.length > 0)
}

function matchSupportedBible(def: ApiBibleVersionDef, list: any[]): any | null {
    if (!Array.isArray(list)) return null
    return (
        list.find((b) => b?.id === def.apiBibleId) ||
        list.find((b) => String(b?.abbreviationLocal || b?.abbreviation || "").toUpperCase() === def.abbreviation) ||
        null
    )
}

async function resolveAvailableBibles(
    apiKey: string,
    fetchImpl: typeof fetch,
    now: () => number
): Promise<{ ok: true; versions: Map<string, ApiBibleAvailableVersion> } | { ok: false; code: ApiBibleErrorCode; error: string }> {
    const keyHash = hashKey(apiKey)
    if (resolvedBibles && resolvedBibles.keyHash === keyHash && now() - resolvedBibles.fetchedAt < CACHE_TTL_MS) {
        return { ok: true, versions: resolvedBibles.versions }
    }

    const res = await fetchJson(`${API_BIBLE_BASE}/bibles?language=eng`, apiKey, fetchImpl)
    if (!res.ok) {
        if (res.offline || !res.status) return { ok: false, code: "offline", error: "You appear to be offline or API.Bible could not be reached." }
        return { ok: false, ...mapHttpError(res.status, "key", "NKJV, NIV, or CSB") }
    }

    const versions = new Map<string, ApiBibleAvailableVersion>()
    for (const def of API_BIBLE_VERSIONS) {
        const match = matchSupportedBible(def, res.body?.data)
        if (!match?.id) continue
        const copyright = cleanVerseText(String(match.copyright || "")) || def.attributionFull
        versions.set(def.localId, {
            id: def.localId,
            apiBibleId: String(match.id),
            name: def.name,
            abbreviation: def.abbreviation,
            copyright
        })
    }

    if (!versions.size) {
        const wanted = API_BIBLE_VERSIONS.map((v) => v.abbreviation).join(", ")
        return {
            ok: false,
            code: "no_access",
            error: `None of ${wanted} are enabled on this API.Bible key. Add them to your app in API.Bible.`
        }
    }

    resolvedBibles = { keyHash, versions, fetchedAt: now() }
    return { ok: true, versions }
}

export async function testApiBibleKey(candidateKey?: string, deps: FetchDeps = {}): Promise<ApiBibleTestResult> {
    const fetchImpl = deps.fetchImpl || fetch
    const now = deps.now || Date.now
    const apiKey = (candidateKey !== undefined ? candidateKey : deps.getKey?.() || "").trim()
    if (!apiKey) {
        return { ok: false, code: "no_key", error: "Enter your API.Bible key first." }
    }

    const resolved = await resolveAvailableBibles(apiKey, fetchImpl, now)
    if (!resolved.ok) return { ok: false, code: resolved.code, error: resolved.error }

    const available = Array.from(resolved.versions.values())
    const first = available[0]
    return {
        ok: true,
        bibleName: first.name,
        abbreviation: first.abbreviation,
        copyright: first.copyright,
        available
    }
}

export async function fetchApiBibleChapter(
    params: { bibleId?: string; bookNumber: number; chapterNumber: number },
    deps: FetchDeps = {}
): Promise<ApiBibleChapterResult> {
    const fetchImpl = deps.fetchImpl || fetch
    const now = deps.now || Date.now
    const reportFums = deps.reportFums || defaultReportFums

    const requestedDef = getApiBibleVersion(params?.bibleId || API_BIBLE_VERSIONS[0].localId)
    if (!requestedDef) {
        return { ok: false, code: "not_found", error: "Unsupported online Bible version." }
    }

    const bookNumber = Number(params?.bookNumber)
    const chapterNumber = Number(params?.chapterNumber)
    const usfmBook = USFM_BOOKS[bookNumber]
    if (!usfmBook || !Number.isInteger(chapterNumber) || chapterNumber < 1) {
        return { ok: false, code: "not_found", error: "Invalid Bible book or chapter." }
    }

    const apiKey = (deps.getKey?.() || "").trim()
    if (!apiKey) {
        return { ok: false, code: "no_key", error: "No API.Bible key saved. Open Scripture > Import > Online Bibles to add your key." }
    }

    const keyHash = hashKey(apiKey)
    const cKey = cacheKey(keyHash, requestedDef.localId, bookNumber, chapterNumber)
    const cached = chapterCache.get(cKey)
    if (cached && now() - cached.fetchedAt < CACHE_TTL_MS) {
        // Refresh LRU position
        chapterCache.delete(cKey)
        chapterCache.set(cKey, cached)
        if (cached.fumsToken) reportFums(cached.fumsToken, fetchImpl)
        return {
            ok: true,
            bibleId: cached.bibleId,
            bookNumber: cached.bookNumber,
            chapterNumber: cached.chapterNumber,
            reference: cached.reference,
            abbreviation: cached.abbreviation,
            copyright: cached.copyright,
            verses: cached.verses,
            cached: true
        }
    }
    if (cached) chapterCache.delete(cKey)

    const resolved = await resolveAvailableBibles(apiKey, fetchImpl, now)
    if (!resolved.ok) return { ok: false, code: resolved.code, error: resolved.error }

    const bible = resolved.versions.get(requestedDef.localId)
    if (!bible) {
        return {
            ok: false,
            code: "no_access",
            error: `This API.Bible key does not have access to ${requestedDef.abbreviation}. Enable ${requestedDef.abbreviation} in your API.Bible dashboard.`
        }
    }

    const chapterId = `${usfmBook}.${chapterNumber}`
    const url = `${API_BIBLE_BASE}/bibles/${encodeURIComponent(bible.apiBibleId)}/chapters/${encodeURIComponent(chapterId)}?content-type=json&include-notes=false&include-titles=false&include-verse-numbers=true`
    const res = await fetchJson(url, apiKey, fetchImpl)
    if (!res.ok) {
        if (res.offline || !res.status) return { ok: false, code: "offline", error: "You appear to be offline or API.Bible could not be reached." }
        return { ok: false, ...mapHttpError(res.status, "chapter", requestedDef.abbreviation) }
    }

    const data = res.body?.data
    const fumsToken = typeof res.body?.meta?.fumsToken === "string" ? res.body.meta.fumsToken : undefined
    const verses = Array.isArray(data?.content)
        ? parseApiBibleJsonContent(data.content)
        : typeof data?.content === "string"
          ? parseApiBibleHtmlContent(data.content)
          : []

    if (!verses.length) {
        return { ok: false, code: "bad_response", error: "API.Bible returned no readable verses for this chapter." }
    }

    const entry: CachedChapter = {
        keyHash,
        bibleId: requestedDef.localId,
        bookNumber,
        chapterNumber,
        reference: cleanVerseText(String(data?.reference || `${usfmBook} ${chapterNumber}`)),
        abbreviation: bible.abbreviation,
        copyright: cleanVerseText(String(data?.copyright || "")) || bible.copyright || requestedDef.attributionShort,
        verses,
        fumsToken,
        fetchedAt: now()
    }

    chapterCache.set(cKey, entry)
    while (chapterCache.size > MAX_CACHED_CHAPTERS) {
        const oldest = chapterCache.keys().next().value
        if (oldest === undefined) break
        chapterCache.delete(oldest)
    }

    if (fumsToken) reportFums(fumsToken, fetchImpl)

    return {
        ok: true,
        bibleId: entry.bibleId,
        bookNumber: entry.bookNumber,
        chapterNumber: entry.chapterNumber,
        reference: entry.reference,
        abbreviation: entry.abbreviation,
        copyright: entry.copyright,
        verses: entry.verses,
        cached: false
    }
}
