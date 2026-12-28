export interface AiSettings {
    autopilotMode?: "suggest" | "auto"
    enabled?: boolean
    showOrb?: boolean // floating AI button, off unless switched on
    hideConnectPrompt?: boolean // "Don't show again" on startup AI connect popup
    paidKeyEnabled?: boolean // user explicitly marked a key as paid for Premium AI help
    stt?: SttSettings
    llm?: LlmSettings

    scripture?: AiScriptureSettings
}

interface SttSettings {
    // enabled?: boolean
    micDeviceId?: string

    engine?: string
    geminiLiveEnabled?: boolean // opt-in online Gemini Live STT for preaching (default OFF)
    followReading?: boolean // opt-in follow-the-reading auto-advance to verse+1 (default OFF)
    verseAutoClearSec?: number // auto-clear verse after N seconds (0 = off)
    noiseSuppression?: boolean // opt-in mic noise suppression (default OFF)
    inputGainDb?: number // mic input gain in dB (-12..+18, default 0)
    customVoicePhrases?: { nextVerse?: string; prevVerse?: string; nextSlide?: string; prevSlide?: string }
    followDecks?: boolean // follow sermon slide decks from speech (default OFF)
    // per-engine options
    engineOptions?: {
        [key: string]: SttEngineOptions
    }
}

export interface SttEngineOptions {
    customPath?: string

    language?: string // transcription language
    model?: string
    customModelPath?: string

    // WIP interpretationMode
    interpretationMode?: boolean
    listenLanguage?: string
    spokenLanguages?: string[]
}

interface LlmSettings {
    provider?: string
    model?: string
}

export type ConfidenceLevels = "ask" | "highest" | "high" | "medium"
interface AiScriptureSettings {
    confidence?: ConfidenceLevels
}
