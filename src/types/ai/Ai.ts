export type AIProviderId = "google" | "openrouter" | "anthropic" | "openai"
export type CliAccountId = "chatgpt" | "gemini" | "claude"
export type AiFeatureState = "starting" | "listening" | "stopped" | "error" | "llm_paused"

export interface CliAccountStatus {
    id: CliAccountId
    label: string
    subtitle: string
    installed: boolean
    loggedIn: boolean
    connected: boolean
    binaryName: string
    installCmd: string
    installUrl: string
    loginCmd?: string
}

export interface CliAccountConnectResult {
    ok: boolean
    state: "connected" | "missing" | "needs_login" | "error"
    message: string
    installCmd?: string
    installUrl?: string
}

export interface AiKeyStatus {
    google: boolean
    openrouter: boolean
    anthropic: boolean
    openai: boolean
    connected: boolean
    hasPaidKey: boolean
    encryptionAvailable: boolean
}

export interface LLMCompleteResponse {
    text: string
    providerUsed?: AIProviderId
    modelUsed?: string
    switchedFrom?: AIProviderId
    error?: string
    code?: string
    retryAfter?: number
}

export interface AiFeatureStatus {
    state: AiFeatureState
    message?: string
    keyless?: boolean
}

export interface MatchResult {
    type: "scripture" | "scripture_version" | "lyrics" | "quote" | "announcement" | "empty"
    content: string // "scripture" = reference (e.g., "Genesis 1:1")
    confidence: number // 1-100

    scriptureMatchType?: "content"
    scriptureTranslation?: string
    scriptureIsNewTranslation?: boolean
}

export interface AiSuggestion {
    id: string
    action: string
    content: string
    timestamp: number
    confidence: number
    trigger?: () => void

    scriptureTranslation?: string
}

// models

export interface EngineStatus {
    updateAvailable?: boolean // works, but a newer model can be downloaded
    ready: boolean
    error?: string
    unsupported?: boolean

    localPath?: string | null
    downloadedModels?: string[]
}

export interface AiSetupOptions {
    action: "download" | "cancel" | "delete" | "verify"
    engineId: string
    modelId?: string
    customPath?: string
}

export interface LLMCompletionOptions {
    systemPrompt?: string
    prompt: string
    jsonSchema?: any
    temperature?: number
    maxTokens?: number
    signal?: AbortSignal
}
