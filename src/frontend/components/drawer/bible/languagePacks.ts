// P2 #12: Sermon language pack registry & capability metadata (reuses listenDetector's ListenLanguage).
import type { ListenLanguage } from "./listenDetector"

export interface SermonLanguagePack {
    id: ListenLanguage
    label: string
    offlineReady: boolean
    onlineReady: boolean
    note: string
}

export const SERMON_LANGUAGE_PACKS: SermonLanguagePack[] = [
    { id: "both", label: "English + Tagalog (Taglish)", offlineReady: true, onlineReady: true, note: "Recommended for Philippine bilingual services (offline + Gemini Live)." },
    { id: "en", label: "English", offlineReady: true, onlineReady: true, note: "English book names, numbers, and voice commands." },
    { id: "tl", label: "Tagalog / Filipino", offlineReady: true, onlineReady: true, note: "Tagalog book names, numbers, and voice commands." },
    { id: "en-es", label: "English + Spanish", offlineReady: true, onlineReady: true, note: "Bilingual English and Spanish detection." },
    { id: "es", label: "Spanish (Español)", offlineReady: true, onlineReady: true, note: "Spanish book names, numbers, and voice commands." }
]

export function getSermonLanguagePack(id?: string): SermonLanguagePack {
    return SERMON_LANGUAGE_PACKS.find((p) => p.id === id) || SERMON_LANGUAGE_PACKS[0]
}
