import { get, writable } from "svelte/store"
import { parseBibleQuery } from "../../../converters/bibleQuery"
import { defaultBibleBookNames } from "../../../converters/bibleReference"
import { Main } from "../../../../types/IPC/Main"
import { ai, drawerTabsData, scriptures } from "../../../stores"
import { bibleFastAllVerses, bibleFastEnter } from "./bibleFast"
import { createBookSecondOpinion, SECOND_OPINION_CONFIDENCE, SECOND_OPINION_TIMEOUT_MS, type SecondOpinionHit } from "./bookSecondOpinion"
import { buildRefKey, detectionLanguage, detectReferences, formatReference, type DetectedReference } from "./listenDetector"
import { listenStore, offerLearnMishearing } from "./listenStore"
import { ensureBundledBibles, loadJsonBible } from "./scripture"
import { isOnlineApiBible } from "./apiBibleAdapter"
import { buildSemanticIndex, type SemanticIndex } from "./semanticMatch"
import { runInSlices } from "./slices"

// Live Sermon screen state & pure helpers.
// Reuses existing listenDetector, bibleFast, bundled Bibles, and output clearing — no new STT engines.

export const CERTAIN_CONFIDENCE = 0.8
export const MAX_TRANSCRIPT_LINES = 500
export const TRANSCRIPT_BUBBLE_PAUSE_MS = 3_000
export const TRANSCRIPT_BUBBLE_MAX_CHARS = 200
const MAX_DETECTIONS = 50
const DEDUPE_MS = 12_000

export interface TranscriptLine {
    id: number
    text: string
    at: number
    lastAt?: number
}

// Join consecutive STT segments (Nemotron emits 1-2 word chunks and splits words with glue=true) into chat bubbles.
export function appendTranscriptSegment(lines: TranscriptLine[], text: string, nowMs: number, glue: boolean, nextId: () => number): TranscriptLine[] {
    const prev = lines[lines.length - 1]
    if (prev) {
        const lastAt = prev.lastAt ?? prev.at
        const joinedLen = prev.text.length + (glue ? 0 : 1) + text.length
        if (glue || (nowMs - lastAt < TRANSCRIPT_BUBBLE_PAUSE_MS && joinedLen <= TRANSCRIPT_BUBBLE_MAX_CHARS)) {
            const sep = glue ? "" : " "
            return [...lines.slice(0, -1), { ...prev, text: prev.text + sep + text, lastAt: nowMs }]
        }
    }
    return [...lines, { id: nextId(), text, at: nowMs, lastAt: nowMs }].slice(-MAX_TRANSCRIPT_LINES)
}

export interface LiveDetection {
    id: number
    reference: string
    key: string
    confidence: number // 0..1 honest detector confidence
    certain: boolean // true only when confidence >= 0.8 and verse number is present
    heardAt: number
    verseText: string
    status: "detected" | "presented" | "queued"
    kind?: "scripture" | "slide"
    learnedFromWord?: string
    bookIndex?: number
}

export type QueueFilter = "all" | "scripture"

export function filterQueueItems(items: LiveDetection[], filter: QueueFilter): LiveDetection[] {
    if (filter === "all") return items
    return items.filter((item) => (item.kind || "scripture") === "scripture")
}

export interface TranscriptSegment {
    text: string
    isRef: boolean
}

export const liveTranscriptLines = writable<TranscriptLine[]>([])
export const liveInterimText = writable<string>("")
export const liveDetections = writable<LiveDetection[]>([])
export const liveSermonQueue = writable<LiveDetection[]>([])
export const selectedDetectionId = writable<number | null>(null)

let nextLineId = 1
let nextDetId = 1
const lastHeardByKey = new Map<string, number>()

// Highlights book/chapter/verse spans inside a transcript line so operators spot references from a distance.
export function highlightTranscript(text: string): TranscriptSegment[] {
    const raw = String(text || "")
    if (!raw) return []
    const res = detectReferences(raw, { threshold: 0.5 })
    const spans: { start: number; end: number }[] = []
    for (const c of res.candidates) {
        const escapedBook = c.book.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/^Psalms$/i, "Psalms?")
        const re = new RegExp(`\\b${escapedBook}\\b(?:\\s+(?:chapter|ch\\.?|kabanata))?\\s*${c.chapter}(?:\\s*(?::|verse|verses|v\\.?|vs\\.?|bersikulo|talata)\\s*${c.startVerse}(?:\\s*(?:[-–]|to|and|hanggang)\\s*\\d+)?)?`, "gi")
        let m: RegExpExecArray | null
        while ((m = re.exec(raw))) {
            spans.push({ start: m.index, end: m.index + m[0].length })
        }
    }
    if (!spans.length) return [{ text: raw, isRef: false }]
    spans.sort((a, b) => a.start - b.start)
    const merged: { start: number; end: number }[] = []
    for (const s of spans) {
        const prev = merged[merged.length - 1]
        if (prev && s.start <= prev.end) prev.end = Math.max(prev.end, s.end)
        else merged.push({ ...s })
    }
    const out: TranscriptSegment[] = []
    let cursor = 0
    for (const s of merged) {
        if (s.start > cursor) out.push({ text: raw.slice(cursor, s.start), isRef: false })
        out.push({ text: raw.slice(s.start, s.end), isRef: true })
        cursor = s.end
    }
    if (cursor < raw.length) out.push({ text: raw.slice(cursor), isRef: false })
    return out
}

export function isCertainDetection(ref: Pick<DetectedReference, "confidence" | "endVerse">): boolean {
    return ref.confidence >= CERTAIN_CONFIDENCE && ref.endVerse !== null
}

// Looks up readable verse text from the active local bundled Bible (offline-ready).
export async function lookupVersePreviewText(reference: string): Promise<string> {
    try {
        const q = parseBibleQuery(reference)
        if (!q) return ""
        await ensureBundledBibles()
        const all = get(scriptures)
        const usableIds = Object.keys(all).filter((id) => !all[id]?.api || isOnlineApiBible(id))
        const activeTab = get(drawerTabsData).scripture?.activeSubTab || ""
        const id = usableIds.includes(activeTab) ? activeTab : usableIds[0] || ""
        if (!id) return ""
        const first = all[id]?.collection?.versions?.[0] || id
        const bible = await loadJsonBible(first)
        if (!bible) return ""
        const book = await bible.getBook(q.book)
        const chapter = await book?.getChapter(q.chapter)
        const verses: any[] = chapter?.data?.verses || []
        const wanted = q.verses.length ? q.verses : [1]
        const picked = wanted
            .slice(0, 3)
            .map((num) => verses.find((v) => Number(v.number) === num))
            .filter(Boolean)
            .map((v) => String(v.value || v.text || "").replace(/<[^>]+>/g, "").trim())
            .filter(Boolean)
        return picked.join(" ")
    } catch {
        return ""
    }
}

export function addDetectedReference(
    ref: DetectedReference,
    nowMs = Date.now(),
    autoLookup = true,
    opts?: { uncertain?: boolean; learnedFromWord?: string }
): LiveDetection | null {
    const prevAt = lastHeardByKey.get(ref.key)
    if (prevAt !== undefined && nowMs - prevAt < DEDUPE_MS) return null
    lastHeardByKey.set(ref.key, nowMs)

    const item: LiveDetection = {
        id: nextDetId++,
        reference: ref.reference,
        key: ref.key,
        confidence: Math.round(ref.confidence * 100) / 100,
        certain: opts?.uncertain ? false : isCertainDetection(ref),
        heardAt: nowMs,
        verseText: "",
        status: "detected",
        ...(opts?.learnedFromWord ? { learnedFromWord: opts.learnedFromWord, bookIndex: ref.bookIndex } : {})
    }

    liveDetections.update((list) => [item, ...list].slice(0, MAX_DETECTIONS))
    if (get(selectedDetectionId) === null) selectedDetectionId.set(item.id)

    if (autoLookup) {
        void lookupVersePreviewText(ref.reference).then((verseText) => {
            if (!verseText) return
            liveDetections.update((list) => list.map((d) => (d.id === item.id ? { ...d, verseText } : d)))
            liveSermonQueue.update((list) => list.map((d) => (d.id === item.id ? { ...d, verseText } : d)))
        })
    }
    return item
}

export function addSecondOpinionDetection(hit: SecondOpinionHit, nowMs = Date.now()): LiveDetection | null {
    const ref: DetectedReference = {
        book: hit.bookName,
        bookIndex: hit.bookIndex,
        chapter: hit.chapter,
        startVerse: hit.verse,
        endVerse: hit.verse,
        reference: hit.reference,
        key: hit.key,
        confidence: SECOND_OPINION_CONFIDENCE,
        sourceText: `${hit.word} ${hit.chapter}:${hit.verse}`
    }
    return addDetectedReference(ref, nowMs, true, { uncertain: true, learnedFromWord: hit.word })
}

const secondOpinion = createBookSecondOpinion({
    isEnabled: () => Boolean(get(ai)?.paidKeyEnabled),
    hasAnthropicKey: async () => {
        const { requestMain } = await import("../../../IPC/main")
        return Boolean((await requestMain(Main.AI_KEY_STATUS))?.anthropic)
    },
    complete: async (req) => {
        const { requestMain } = await import("../../../IPC/main")
        return (await requestMain(Main.AI_LLM_COMPLETE, req, undefined, SECOND_OPINION_TIMEOUT_MS + 500)) || { text: "", error: "No response" }
    },
    verifyVerse: async (bookIndex, chapter, verse) => {
        const ref = formatReference({ bookIndex, chapter, startVerse: verse, endVerse: verse })
        return Boolean(await lookupVersePreviewText(ref))
    },
    onSuggestion: (hit) => {
        addSecondOpinionDetection(hit)
    }
})

// a reference is often split across fragments ("John chapter" | "three verse sixteen")
const ASSEMBLE_MS = 10_000
let recent: { text: string; at: number; glue: boolean }[] = []

export function recordLiveTranscript(text: string, isInterim: boolean, nowMs = Date.now(), glue = false) {
    const clean = String(text || "").trim()
    if (isInterim) {
        liveInterimText.set(clean)
        return
    }
    liveInterimText.set("")
    if (!clean) return
    liveTranscriptLines.update((lines) => appendTranscriptSegment(lines, clean, nowMs, glue, () => nextLineId++))

    const lang = detectionLanguage(get(listenStore).config.language)
    recent = [...recent.filter((part) => nowMs - part.at < ASSEMBLE_MS), { text: clean, at: nowMs, glue }]
    const assembled = recent.reduce((all, part) => all + (all && !part.glue ? " " : "") + part.text, "")
    const det = detectReferences(assembled, { threshold: 0.55, language: lang })
    // every one, so an earlier reference still in the text cannot hide a newer one
    let detectedAny = false
    for (const ref of [...det.candidates].reverse()) {
        if (ref.confidence >= 0.55) {
            detectedAny = true
            addDetectedReference(ref, nowMs)
        }
    }
    if (!detectedAny) secondOpinion.maybeAsk(clean, lang)
}

export async function presentDetection(item: LiveDetection): Promise<boolean> {
    selectedDetectionId.set(item.id)
    const ok = await bibleFastEnter(item.reference, true, true)
    if (ok) {
        liveDetections.update((list) => list.map((d) => (d.id === item.id ? { ...d, status: "presented" } : d)))
        if (item.learnedFromWord && item.bookIndex !== undefined) {
            offerLearnMishearing(item.learnedFromWord, item.bookIndex)
        }
    }
    return ok
}

export function queueDetection(item: LiveDetection) {
    liveSermonQueue.update((q) => (q.some((x) => x.key === item.key) ? q : [...q, { ...item, status: "queued" }]))
    liveDetections.update((list) => list.map((d) => (d.id === item.id && d.status === "detected" ? { ...d, status: "queued" } : d)))
}

// A verse the operator searched for, shaped like a heard one so it queues and presents the same way.
export async function findVerse(reference: string): Promise<LiveDetection | null> {
    const q = parseBibleQuery(reference)
    if (!q) return null
    const verseText = await lookupVersePreviewText(reference)
    if (!verseText) return null
    const ref = { book: defaultBibleBookNames[q.book], bookIndex: q.book - 1, chapter: q.chapter, startVerse: q.verses[0] || 1, endVerse: q.verses.length ? q.verses[q.verses.length - 1] : null }
    return { id: nextDetId++, reference: formatReference(ref), key: buildRefKey(ref), confidence: 1, certain: true, heardAt: Date.now(), verseText, status: "detected" }
}

let wordIndex: SemanticIndex | null = null
let wordIndexIds = ""

// A reference gives that verse; any other text is matched against the words of the installed Bibles.
export async function searchVerses(query: string): Promise<LiveDetection[]> {
    if (parseBibleQuery(query)) {
        const verse = await findVerse(query)
        return verse ? [verse] : []
    }
    const verses = await bibleFastAllVerses(wordIndexIds)
    if (verses) {
        wordIndex = await runInSlices(buildSemanticIndex(verses.list))
        wordIndexIds = verses.ids
    }
    return (wordIndex?.searchMeaning(query, 12) || []).map((hit) => ({
        id: nextDetId++,
        reference: hit.reference,
        key: hit.key,
        confidence: hit.confidence,
        certain: false,
        heardAt: Date.now(),
        verseText: hit.verse.text.replace(/<[^>]+>/g, "").trim(),
        status: "detected"
    }))
}

export function removeQueued(id: number) {
    liveSermonQueue.update((q) => q.filter((x) => x.id !== id))
}

export function clearQueue() {
    liveSermonQueue.set([])
}

export function clearDetectionHistory() {
    liveDetections.set([])
    selectedDetectionId.set(null)
    lastHeardByKey.clear()
    recent = []
}

export function resetLiveSermonState() {
    liveTranscriptLines.set([])
    liveInterimText.set("")
    liveDetections.set([])
    liveSermonQueue.set([])
    selectedDetectionId.set(null)
    lastHeardByKey.clear()
    recent = []
    secondOpinion.reset()
}

// Pure keyboard helper: digits 1-9 select & present detections 0..8 when not typing or inside a modal/popup.
export function detectionIndexForKey(key: string, count: number, isTypingTarget: boolean, modalOpen = false): number {
    if (isTypingTarget || modalOpen || !/^[1-9]$/.test(key)) return -1
    const idx = Number(key) - 1
    return idx < count ? idx : -1
}
