import { get, writable } from "svelte/store"
import { parseBibleQuery } from "../../../converters/bibleQuery"
import { drawerTabsData, scriptures } from "../../../stores"
import { clearAll } from "../../output/clear"
import { bibleFastEnter } from "./bibleFast"
import { detectionLanguage, detectReferences, type DetectedReference } from "./listenDetector"
import { listenStore } from "./listenStore"
import { ensureBundledBibles, loadJsonBible } from "./scripture"

// Live Sermon screen state & pure helpers.
// Reuses existing listenDetector, bibleFast, bundled Bibles, and output clearing — no new STT engines.

export const CERTAIN_CONFIDENCE = 0.8
const MAX_TRANSCRIPT_LINES = 120
const MAX_DETECTIONS = 50
const DEDUPE_MS = 12_000

export interface TranscriptLine {
    id: number
    text: string
    at: number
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
        const localIds = Object.keys(all).filter((id) => !all[id]?.api)
        const activeTab = get(drawerTabsData).scripture?.activeSubTab || ""
        const id = localIds.includes(activeTab) ? activeTab : localIds[0] || ""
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

export function addDetectedReference(ref: DetectedReference, nowMs = Date.now(), autoLookup = true): LiveDetection | null {
    const prevAt = lastHeardByKey.get(ref.key)
    if (prevAt !== undefined && nowMs - prevAt < DEDUPE_MS) return null
    lastHeardByKey.set(ref.key, nowMs)

    const item: LiveDetection = {
        id: nextDetId++,
        reference: ref.reference,
        key: ref.key,
        confidence: Math.round(ref.confidence * 100) / 100,
        certain: isCertainDetection(ref),
        heardAt: nowMs,
        verseText: "",
        status: "detected"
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

export function recordLiveTranscript(text: string, isInterim: boolean, nowMs = Date.now()) {
    const clean = String(text || "").trim()
    if (isInterim) {
        liveInterimText.set(clean)
        return
    }
    liveInterimText.set("")
    if (!clean) return
    liveTranscriptLines.update((lines) => [...lines, { id: nextLineId++, text: clean, at: nowMs }].slice(-MAX_TRANSCRIPT_LINES))

    const lang = detectionLanguage(get(listenStore).config.language)
    const det = detectReferences(clean, { threshold: 0.55, language: lang })
    if (det.detected && det.top) {
        addDetectedReference(det.top, nowMs)
    }
}

export async function presentDetection(item: LiveDetection): Promise<boolean> {
    selectedDetectionId.set(item.id)
    const ok = await bibleFastEnter(item.reference, true, true)
    if (ok) {
        liveDetections.update((list) => list.map((d) => (d.id === item.id ? { ...d, status: "presented" } : d)))
    }
    return ok
}

export function queueDetection(item: LiveDetection) {
    liveSermonQueue.update((q) => (q.some((x) => x.key === item.key) ? q : [...q, { ...item, status: "queued" }]))
    liveDetections.update((list) => list.map((d) => (d.id === item.id && d.status === "detected" ? { ...d, status: "queued" } : d)))
}

export function removeQueued(id: number) {
    liveSermonQueue.update((q) => q.filter((x) => x.id !== id))
}

export function clearQueue() {
    liveSermonQueue.set([])
}

// Clears the live output screen while keeping all detected verses, queue, and transcript history intact.
export function clearOutputKeepHistory() {
    clearAll()
}

export function clearDetectionHistory() {
    liveDetections.set([])
    selectedDetectionId.set(null)
    lastHeardByKey.clear()
}

export function resetLiveSermonState() {
    liveTranscriptLines.set([])
    liveInterimText.set("")
    liveDetections.set([])
    liveSermonQueue.set([])
    selectedDetectionId.set(null)
    lastHeardByKey.clear()
}

// Pure keyboard helper: digits 1-9 select & present detections 0..8 when not typing or inside a modal/popup.
export function detectionIndexForKey(key: string, count: number, isTypingTarget: boolean, modalOpen = false): number {
    if (isTypingTarget || modalOpen || !/^[1-9]$/.test(key)) return -1
    const idx = Number(key) - 1
    return idx < count ? idx : -1
}
