import { get, writable } from "svelte/store"
import { DEFAULT_DEDUPE_WINDOW_MS, detectReferences, type DetectedReference, type ListenLanguage } from "./listenDetector"

export interface ListenConfig {
    enabled: boolean
    alwaysAsk: boolean // default ON (never auto-displays to Live)
    autoPreview: boolean // optional auto-send to Preview (default OFF)
    language: ListenLanguage
    threshold: number
    modelId: "tiny" | "base" | "small"
    micDeviceId: string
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
        language: LANGUAGES.includes(savedLanguage) ? savedLanguage : "en-es",
        threshold: 0.65,
        modelId: "base",
        micDeviceId: ""
    },
    transcripts: [],
    candidates: [],
    pendingPrompt: null,
    status: "Idle (offline STT binary/model required for live mic)"
}

export const listenStore = writable<ListenState>(DEFAULT_STATE)

const lastSeenByKey = new Map<string, number>()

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

    if (!result.detected || !result.top) return null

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
