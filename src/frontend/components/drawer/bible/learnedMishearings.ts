// User-confirmed learned mishearings for Bible book names (never learns silently).
// Single source of truth for canonical books: BOOKS in listenDetector.ts.
import {
    BOOKS,
    detectReferences,
    findBookIndex,
    isKnownBookAlias,
    normalizeBookKey,
    normalizeTranscript,
    parseNumberAt,
    setLearnedBookAliases,
    type ListenLanguage
} from "./listenDetector"

export const LEARNED_MISHEARINGS_KEY = "listenLearnedMishearings"
export const LEARN_OFFER_WINDOW_MS = 2 * 60 * 1000

const CHAPTER_MARKERS = new Set(["chapter", "chap", "ch", "kabanata", "kapitulo", "tsapter", "capitulo"])
const VERSE_MARKERS = new Set(["verse", "verses", "v", "vv", "vs", "talata", "bersikulo", "berso", "versiculo", "versiculos", "verso"])

// Everyday words (EN/TL/ES), structural words, numbers, and common church words that must never be learned as book aliases.
const STOPWORDS = new Set([
    "the", "and", "for", "that", "this", "with", "from", "have", "has", "had", "not", "you", "your",
    "all", "can", "was", "were", "are", "but", "our", "out", "day", "get", "him", "his", "her",
    "how", "man", "new", "now", "old", "see", "way", "who", "did", "its", "let", "put", "say", "said",
    "says", "she", "too", "use", "about", "what", "when", "where", "which", "while", "will", "would",
    "could", "should", "there", "their", "they", "them", "then", "than", "been", "being", "very",
    "just", "like", "more", "some", "such", "only", "also", "back", "good", "well", "make", "take",
    "come", "know", "time", "year", "life", "love", "word", "words", "book", "books", "bible",
    "gospel", "because", "people", "que",
    "romance", "genius", "number", "judge", "matter", "mother", "heroes", "salt", "joan",
    "chapter", "chap", "verse", "verses", "read", "reading", "turn", "open", "look", "into",
    "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "first", "second", "third",
    "god", "lord", "jesus", "christ", "spirit", "holy", "faith", "hope", "grace", "peace", "church", "pray", "prayer",
    "sabi", "natin", "tayo", "ang", "mga", "ito", "iyon", "dito", "doon", "para", "pero", "kung",
    "kapag", "dahil", "kabanata", "kapitulo", "tsapter", "talata", "bersikulo", "berso", "buksan", "basahin",
    "capitulo", "versiculo", "versiculos", "verso", "libro", "carta", "dios", "senor", "cristo",
    "amor", "vida", "palabra", "iglesia", "fe", "esperanza", "gracia", "paz", "vamos", "abran", "leamos"
])

export interface UnrecognisedBookRef {
    word: string
    chapter: number
    verse: number
}

export interface LearnedMishearingEntry {
    word: string
    bookIndex: number
    bookName: string
}

let memoryMap: Record<string, number> = {}

function saveToStorage(map: Record<string, number>): void {
    try {
        globalThis.localStorage?.setItem?.(LEARNED_MISHEARINGS_KEY, JSON.stringify(map))
    } catch {
        // Ignore storage errors (private mode / quota)
    }
}

function phoneticSkeleton(raw: string): string {
    return normalizeBookKey(raw)
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .replace(/^[123]\s+/, "")
        .replace(/[^a-z]/g, "")
        .replace(/ph/g, "f")
        .replace(/sh/g, "s")
        .replace(/c(?=[ei])/g, "s")
        .replace(/[cq]/g, "k")
        .replace(/z/g, "s")
        .replace(/v/g, "b")
        .replace(/y/g, "i")
        .replace(/(.)\1+/g, "$1")
}

function editDistance(a: string, b: string): number {
    const m = a.length
    const n = b.length
    const prev = Array.from({ length: n + 1 }, (_, j) => j)
    for (let i = 1; i <= m; i += 1) {
        let diag = prev[0]
        prev[0] = i
        for (let j = 1; j <= n; j += 1) {
            const temp = prev[j]
            const cost = a[i - 1] === b[j - 1] ? 0 : 1
            prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + cost)
            diag = temp
        }
    }
    return prev[n]
}

export function resemblesBook(raw: string, bookIndex: number): boolean {
    if (!Number.isInteger(bookIndex) || bookIndex < 0 || bookIndex >= BOOKS.length) return false
    const word = phoneticSkeleton(raw)
    if (!word) return false
    const book = BOOKS[bookIndex]
    const candidates = [book.name, book.tl, ...book.es]
    for (const name of candidates) {
        const target = phoneticSkeleton(name)
        if (!target || word[0] !== target[0]) continue
        const maxLen = Math.max(word.length, target.length)
        if (editDistance(word, target) / maxLen <= 0.45) return true
    }
    return false
}

export function loadLearnedMishearings(): Record<string, number> {
    const next: Record<string, number> = {}
    try {
        const raw = globalThis.localStorage?.getItem?.(LEARNED_MISHEARINGS_KEY)
        if (raw) {
            const parsed = JSON.parse(raw)
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                for (const [k, v] of Object.entries(parsed)) {
                    const idx = Number(v)
                    const check = canLearnWord(k, idx)
                    if (check.ok && Number.isInteger(idx) && idx >= 0 && idx < BOOKS.length) {
                        next[check.normalized] = idx
                    }
                }
            }
        }
    } catch {
        // Ignore malformed storage
    }
    memoryMap = next
    setLearnedBookAliases(memoryMap)
    return { ...memoryMap }
}

export function getLearnedMishearings(): Record<string, number> {
    return { ...memoryMap }
}

export function listLearnedMishearings(): LearnedMishearingEntry[] {
    return Object.entries(memoryMap)
        .filter(([, idx]) => idx >= 0 && idx < BOOKS.length)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([word, bookIndex]) => ({ word, bookIndex, bookName: BOOKS[bookIndex].name }))
}

export function isStopword(raw: string): boolean {
    const key = normalizeBookKey(raw)
    if (!key) return true
    return STOPWORDS.has(key) || isKnownBookAlias(key) || findBookIndex(key) !== -1
}

export function canLearnWord(raw: string, bookIndex?: number): { ok: boolean; normalized: string; reason?: string } {
    const normalized = normalizeBookKey(raw)
    if (!normalized) return { ok: false, normalized, reason: "empty word" }
    if (normalized.includes(" ")) return { ok: false, normalized, reason: "single word only" }
    if (normalized.length < 3) return { ok: false, normalized, reason: "too short" }
    if (/\d/.test(normalized)) return { ok: false, normalized, reason: "contains digit" }
    if (isKnownBookAlias(normalized) || findBookIndex(normalized) !== -1) {
        return { ok: false, normalized, reason: "already a known book" }
    }
    if (STOPWORDS.has(normalized)) return { ok: false, normalized, reason: "common word" }
    if (bookIndex !== undefined && !resemblesBook(normalized, bookIndex)) {
        return { ok: false, normalized, reason: "does not resemble book" }
    }
    return { ok: true, normalized }
}

export function addLearnedMishearing(word: string, bookIndex: number): { ok: boolean; reason?: string } {
    if (!Number.isInteger(bookIndex) || bookIndex < 0 || bookIndex >= BOOKS.length) {
        return { ok: false, reason: "invalid book" }
    }
    const check = canLearnWord(word, bookIndex)
    if (!check.ok) return { ok: false, reason: check.reason }
    memoryMap = { ...memoryMap, [check.normalized]: bookIndex }
    setLearnedBookAliases(memoryMap)
    saveToStorage(memoryMap)
    return { ok: true }
}

export function removeLearnedMishearing(word: string): void {
    const key = normalizeBookKey(word)
    if (!key || !(key in memoryMap)) return
    const next = { ...memoryMap }
    delete next[key]
    memoryMap = next
    setLearnedBookAliases(memoryMap)
    saveToStorage(memoryMap)
}

export function clearLearnedMishearings(): void {
    memoryMap = {}
    setLearnedBookAliases(memoryMap)
    saveToStorage(memoryMap)
}

// Extracts an unrecognised "<word> [chapter] <chapter> verse <n>" or "<word> <chapter>:<n>" transcript.
export function extractUnrecognisedBookRef(transcript: string, language: ListenLanguage = "both"): UnrecognisedBookRef | null {
    const raw = String(transcript || "").trim()
    if (!raw) return null
    if (detectReferences(raw, { language }).detected) return null

    const norm = normalizeTranscript(raw)
    if (!norm) return null
    const tokens = norm.split(" ").filter(Boolean)

    for (let i = 0; i < tokens.length - 1; i += 1) {
        const word = tokens[i]
        const check = canLearnWord(word)
        if (!check.ok) continue

        // Compact "<word> <chapter>:<verse>"
        const colon = tokens[i + 1].match(/^(\d{1,3}):(\d{1,3})/)
        if (colon) {
            const chapter = Number.parseInt(colon[1], 10)
            const verse = Number.parseInt(colon[2], 10)
            if (chapter >= 1 && verse >= 1 && verse <= 176) return { word: check.normalized, chapter, verse }
            continue
        }

        // "<word> (chapter)? <chapter> verse <verse>"
        let pos = i + 1
        if (CHAPTER_MARKERS.has(tokens[pos])) pos += 1
        const ch = parseNumberAt(tokens, pos, language)
        if (!ch || ch.value < 1) continue
        pos += ch.length
        if (pos >= tokens.length || !VERSE_MARKERS.has(tokens[pos])) continue
        pos += 1
        const vs = parseNumberAt(tokens, pos, language)
        if (!vs || vs.value < 1 || vs.value > 176) continue
        return { word: check.normalized, chapter: ch.value, verse: vs.value }
    }

    return null
}

// Hydrate once on module load so detectReferences sees persisted aliases immediately.
loadLearnedMishearings()
