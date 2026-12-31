import { get, writable } from "svelte/store"
import {
    addLearnedMishearing,
    canLearnWord,
    extractUnrecognisedBookRef,
    LEARN_OFFER_WINDOW_MS,
    listLearnedMishearings,
    removeLearnedMishearing,
    type LearnedMishearingEntry,
    type UnrecognisedBookRef
} from "./learnedMishearings"
import { BOOKS, DEFAULT_DEDUPE_WINDOW_MS, detectReferences, findBookIndex, type DetectedReference, type ListenLanguage } from "./listenDetector"

export interface ListenConfig {
    enabled: boolean
    alwaysAsk: boolean // default ON (never auto-displays to Live)
    autoPreview: boolean // optional auto-send to Preview (default OFF)
    language: ListenLanguage
    threshold: number
}

export interface ListenState {
    panelOpen: boolean
    config: ListenConfig
    transcripts: Array<{ text: string; ts: number }>
    candidates: DetectedReference[]
    pendingPrompt: DetectedReference | null
    status: string
}

const LANGUAGE_KEY = "listenLanguage"
const LANGUAGES: ListenLanguage[] = ["en", "tl", "both", "es", "en-es"]
const savedLanguage = globalThis.localStorage?.getItem?.(LANGUAGE_KEY) as ListenLanguage

const DEFAULT_STATE: ListenState = {
    panelOpen: false,
    config: {
        enabled: false,
        alwaysAsk: true,
        autoPreview: false,
        language: LANGUAGES.includes(savedLanguage) ? savedLanguage : "both",
        threshold: 0.65
    },
    transcripts: [],
    candidates: [],
    pendingPrompt: null,
    status: "Idle (offline STT binary/model required for live mic)"
}

export const listenStore = writable<ListenState>(DEFAULT_STATE)
export const learnedMishearings = writable<LearnedMishearingEntry[]>(listLearnedMishearings())
export const pendingLearnOffer = writable<{ word: string; bookIndex: number; bookName: string } | null>(null)

const lastSeenByKey = new Map<string, number>()
let lastUnrecognised: (UnrecognisedBookRef & { ts: number }) | null = null

export function noteUnrecognisedTranscript(text: string, nowMs = Date.now()): void {
    const lang = get(listenStore).config.language
    const ref = extractUnrecognisedBookRef(text, lang)
    if (ref) lastUnrecognised = { ...ref, ts: nowMs }
}

export function offerLearnMishearing(word: string, bookIndex: number): boolean {
    const check = canLearnWord(word, bookIndex)
    if (!check.ok) return false
    pendingLearnOffer.set({ word: check.normalized, bookIndex, bookName: BOOKS[bookIndex].name })
    return true
}

export function noteManualVerseSearch(bookIndex: number, chapter: number, verses: number[], nowMs = Date.now()): void {
    if (!lastUnrecognised) return
    if (nowMs - lastUnrecognised.ts > LEARN_OFFER_WINDOW_MS) {
        lastUnrecognised = null
        return
    }
    if (!Number.isInteger(bookIndex) || bookIndex < 0 || bookIndex >= BOOKS.length) return
    if (findBookIndex(lastUnrecognised.word) !== -1) {
        lastUnrecognised = null
        return
    }
    if (chapter === lastUnrecognised.chapter && verses.includes(lastUnrecognised.verse)) {
        offerLearnMishearing(lastUnrecognised.word, bookIndex)
    }
}

export function acceptLearnOffer(): boolean {
    const offer = get(pendingLearnOffer)
    if (!offer) return false
    const res = addLearnedMishearing(offer.word, offer.bookIndex)
    learnedMishearings.set(listLearnedMishearings())
    pendingLearnOffer.set(null)
    lastUnrecognised = null
    return res.ok
}

export function dismissLearnOffer(): void {
    pendingLearnOffer.set(null)
}

export function removeLearnedWord(word: string): void {
    removeLearnedMishearing(word)
    learnedMishearings.set(listLearnedMishearings())
}

export function resetLearnOfferState(): void {
    lastUnrecognised = null
    pendingLearnOffer.set(null)
    learnedMishearings.set(listLearnedMishearings())
}

export function updateListenConfig(patch: Partial<ListenConfig>) {
    if (patch.language) globalThis.localStorage?.setItem?.(LANGUAGE_KEY, patch.language)
    listenStore.update((s) => ({
        ...s,
        config: {
            ...s.config,
            ...patch,
            threshold: Math.min(0.95, Math.max(0.4, Number(patch.threshold ?? s.config.threshold) || 0.65))
        }
    }))
}

export function toggleListenPanel(force?: boolean) {
    listenStore.update((s) => ({
        ...s,
        panelOpen: force !== undefined ? force : !s.panelOpen
    }))
}

export function dismissListenPrompt() {
    listenStore.update((s) => ({ ...s, pendingPrompt: null }))
}

export function ingestTranscript(
    text: string,
    options: { nowMs?: number; onShowPreview?: (ref: DetectedReference) => void } = {}
): DetectedReference | null {
    const cleaned = String(text || "").trim()
    if (!cleaned) return null
    const nowMs = options.nowMs ?? Date.now()
    const st = get(listenStore)
    const result = detectReferences(cleaned, {
        threshold: st.config.threshold,
        language: st.config.language
    })

    listenStore.update((s) => ({
        ...s,
        transcripts: [...s.transcripts.slice(-19), { text: cleaned, ts: nowMs }]
    }))

    if (!result.detected || !result.top) {
        noteUnrecognisedTranscript(cleaned, nowMs)
        return null
    }

    const top = result.top
    const prev = lastSeenByKey.get(top.key) || 0
    if (nowMs - prev < DEFAULT_DEDUPE_WINDOW_MS) return null
    lastSeenByKey.set(top.key, nowMs)

    listenStore.update((s) => ({
        ...s,
        candidates: [top, ...s.candidates.filter((c) => c.key !== top.key)].slice(0, 10),
        pendingPrompt: s.config.alwaysAsk ? top : s.pendingPrompt
    }))

    if (!st.config.alwaysAsk && st.config.autoPreview && options.onShowPreview) {
        options.onShowPreview(top)
    }

    return top
}
